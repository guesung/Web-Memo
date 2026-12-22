import {
	type CanActivate,
	type ExecutionContext,
	HttpException,
	HttpStatus,
	Injectable,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { FixedWindowRateLimiter } from "../common/rate-limit.js";

/** IP 하나가 1분에 보낼 수 있는 피드백 수. 사람이 쓰는 글이라 이 정도면 정상 사용에 걸리지 않는다 */
export const FEEDBACK_LIMIT_PER_MINUTE = 5;
const WINDOW_MS = 60_000;

/**
 * 호출자 IP. 배포에서는 Caddy가 Cloudflare가 알려 준 실제 IP를 `X-Real-IP`로 덮어써 보내므로(infra/oracle/caddy/Caddyfile) 그 값을 먼저 본다.
 * 프록시 없이 직접 붙으면(로컬·테스트) 소켓 주소를 쓴다.
 */
export const readClientIp = (request: Request): string =>
	request.header("x-real-ip")?.trim() ||
	request.socket?.remoteAddress ||
	"unknown";

/**
 * 로그인 없이 부르는 `POST /feedbacks`의 남용을 막는다: IP당 분당 5회, 넘으면 429 `{ error: "rate_limited" }`와 `Retry-After`(초).
 * @description 로그인 확인보다 먼저 돌아 스팸이 인증 서버 호출을 일으키지 못하게 한다. 이 엔드포인트에만 건다.
 * 상태는 메모리에만 있어 서버를 다시 띄우면 초기화된다.
 */
@Injectable()
export class FeedbackRateLimitGuard implements CanActivate {
	private readonly limiter = new FixedWindowRateLimiter(
		FEEDBACK_LIMIT_PER_MINUTE,
		WINDOW_MS,
	);

	canActivate(context: ExecutionContext) {
		const http = context.switchToHttp();
		const result = this.limiter.consume(
			readClientIp(http.getRequest<Request>()),
		);

		if (result.allowed) {
			return true;
		}

		http
			.getResponse<Response>()
			.setHeader("Retry-After", String(Math.ceil(result.retryAfterMs / 1000)));

		throw new HttpException(
			{ error: "rate_limited" },
			HttpStatus.TOO_MANY_REQUESTS,
		);
	}
}
