import {
	type CanActivate,
	type ExecutionContext,
	HttpException,
	HttpStatus,
	Injectable,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Request, Response } from "express";
import { AuthUnavailableError, TokenRejectedError } from "../auth/auth-user.js";
import { SupabaseTokenVerifier } from "../auth/supabase-token-verifier.service.js";
import { readClientIp } from "../common/client-ip.js";
import { FixedWindowRateLimiter } from "../common/rate-limit.js";
import type { Env } from "../config/env.validation.js";
import { isRateLimitExempt } from "./rate-limit-exempt.js";

/** 로그인 사용자 한 명의 분당 기본 한도. 화면 하나가 요청 몇 개를 동시에 보내도 정상 사용에는 걸리지 않는 값이다 */
export const DEFAULT_USER_LIMIT_PER_MINUTE = 120;
/** 로그인하지 않은 호출자 IP 하나의 분당 기본 한도 */
export const DEFAULT_IP_LIMIT_PER_MINUTE = 60;
const WINDOW_MS = 60_000;
/** 키 수의 상한. 서버 한 대의 메모리에서 한도 장부가 차지할 크기를 묶는다 */
const MAX_KEYS = 20_000;

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

/**
 * 모든 엔드포인트의 호출 빈도를 막는 전역 가드(`APP_GUARD`). 제외 경로는 `rate-limit-exempt.ts`.
 * @description 로그인 사용자(토큰이 확인된 요청)는 사용자 id로, 그 밖에는 클라이언트 IP로 센다. 넘으면 429 `{ error: "rate_limited" }`와 `Retry-After`(초).
 * 컨트롤러 가드보다 먼저 돌므로 여기서 토큰을 직접 확인한다 — 확인 결과는 `SupabaseTokenVerifier`가 60초 기억하므로 컨트롤러의 `SupabaseAuthGuard`가 다시 묻지 않는다.
 * 토큰이 거절되거나 확인할 수 없으면 사용자로 인정하지 않고 IP 한도를 적용한다(위조 토큰으로 남의 한도를 쓰거나 인증 서버를 두드리지 못하게 한다).
 * 그 요청의 401·503 응답은 뒤의 컨트롤러 가드가 만든다. 상태는 메모리라 재시작하면 초기화되고, 서버를 여러 대로 늘리면 대수만큼 한도가 늘어난다.
 */
@Injectable()
export class GlobalRateLimitGuard implements CanActivate {
	private readonly userLimiter: FixedWindowRateLimiter;
	private readonly ipLimiter: FixedWindowRateLimiter;

	constructor(
		config: ConfigService<Env, true>,
		private readonly verifier: SupabaseTokenVerifier,
	) {
		this.userLimiter = new FixedWindowRateLimiter(
			config.get("RATE_LIMIT_USER_PER_MINUTE", { infer: true }) ??
				DEFAULT_USER_LIMIT_PER_MINUTE,
			WINDOW_MS,
			MAX_KEYS,
		);
		this.ipLimiter = new FixedWindowRateLimiter(
			config.get("RATE_LIMIT_IP_PER_MINUTE", { infer: true }) ??
				DEFAULT_IP_LIMIT_PER_MINUTE,
			WINDOW_MS,
			MAX_KEYS,
		);
	}

	async canActivate(context: ExecutionContext) {
		const http = context.switchToHttp();
		const request = http.getRequest<Request>();

		if (isRateLimitExempt(request.path)) {
			return true;
		}

		const userId = await this.readVerifiedUserId(request);
		const result = userId
			? this.userLimiter.consume(`user:${userId}`)
			: this.ipLimiter.consume(`ip:${readClientIp(request)}`);

		if (result.allowed) {
			return true;
		}

		http
			.getResponse<Response>()
			.setHeader(
				"Retry-After",
				String(Math.max(1, Math.ceil(result.retryAfterMs / 1000))),
			);

		throw new HttpException(
			{ error: "rate_limited" },
			HttpStatus.TOO_MANY_REQUESTS,
		);
	}

	/** 확인된 사용자 id. 토큰이 없거나 거절·확인 불가면 null(그 응답은 컨트롤러 가드가 정한다) */
	private async readVerifiedUserId(request: Request) {
		const token = BEARER_PATTERN.exec(
			request.header("authorization") ?? "",
		)?.[1];

		if (!token) {
			return null;
		}

		try {
			return (await this.verifier.verify(token)).id;
		} catch (error) {
			if (
				error instanceof TokenRejectedError ||
				error instanceof AuthUnavailableError
			) {
				return null;
			}

			throw error;
		}
	}
}
