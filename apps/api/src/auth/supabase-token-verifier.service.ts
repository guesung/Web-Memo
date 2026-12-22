import { createHash } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation.js";
import {
	AuthUnavailableError,
	type AuthUser,
	TokenRejectedError,
} from "./auth-user.js";

/** 같은 토큰을 다시 확인하지 않는 최대 시간. 로그아웃·계정 삭제가 이 시간 안에는 반영되지 않을 수 있다 */
export const TOKEN_CACHE_TTL_MS = 60_000;
/** 캐시에 두는 토큰 수의 상한. 넘으면 가장 오래된 것부터 버린다 */
export const TOKEN_CACHE_MAX_ENTRIES = 1000;
const GOTRUE_TIMEOUT_MS = 5000;

interface CacheEntry {
	user: AuthUser;
	expiresAt: number;
}

/** 토큰 문자열 대신 해시를 키로 둔다. 메모리 덤프나 로그에 토큰 원문이 남지 않게 하려는 것이다 */
const toCacheKey = (token: string) =>
	createHash("sha256").update(token).digest("hex");

/**
 * JWT의 exp(초)를 ms로 읽는다. 서명은 확인하지 않는다 — 검증은 GoTrue가 했고, 이 값은 캐시 만료를
 * 토큰 만료보다 늦추지 않으려는 용도로만 쓴다. 읽지 못하면 null.
 */
const readTokenExpiry = (token: string): number | null => {
	try {
		const payload = JSON.parse(
			Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
		) as { exp?: unknown };

		return typeof payload.exp === "number" ? payload.exp * 1000 : null;
	} catch {
		return null;
	}
};

/**
 * Supabase 액세스 토큰을 GoTrue `GET /auth/v1/user`로 확인한다.
 * @description 이 프로젝트는 JWT를 레거시 HS256으로 서명해 공개 키 집합(JWKS)이 비어 있고 서명 비밀은 API에 없다.
 * 그래서 서명을 직접 검증하지 않고 Auth 서버에 묻는다. 매 요청마다 묻지 않도록 성공 결과를 짧게 기억한다.
 * 같은 토큰으로 동시에 들어온 요청은 확인 호출 하나를 나눠 쓴다.
 */
@Injectable()
export class SupabaseTokenVerifier {
	private readonly logger = new Logger(SupabaseTokenVerifier.name);
	private readonly cache = new Map<string, CacheEntry>();
	private readonly inflight = new Map<string, Promise<AuthUser>>();

	constructor(private readonly config: ConfigService<Env, true>) {}

	/** 주소와 anon 키가 모두 있어야 한다. 빈 문자열도 "없음"으로 본다 */
	get isConfigured() {
		return Boolean(
			this.config.get("SUPABASE_URL", { infer: true }) &&
				this.config.get("SUPABASE_ANON_KEY", { infer: true }),
		);
	}

	/** 유효하면 사용자, 거절되면 TokenRejectedError, 확인할 수 없으면 AuthUnavailableError */
	async verify(token: string, now = Date.now()): Promise<AuthUser> {
		const key = toCacheKey(token);
		const cached = this.cache.get(key);

		if (cached && cached.expiresAt > now) {
			return cached.user;
		}

		this.cache.delete(key);

		if (!this.isConfigured) {
			throw new AuthUnavailableError(
				"SUPABASE_URL·SUPABASE_ANON_KEY가 없습니다",
			);
		}

		const pending = this.inflight.get(key);

		if (pending) {
			return pending;
		}

		const request = this.fetchUser(token)
			.then((user) => {
				this.remember(key, user, token, now);

				return user;
			})
			.finally(() => this.inflight.delete(key));

		this.inflight.set(key, request);

		return request;
	}

	private remember(key: string, user: AuthUser, token: string, now: number) {
		const tokenExpiry = readTokenExpiry(token);
		const expiresAt = Math.min(
			now + TOKEN_CACHE_TTL_MS,
			tokenExpiry ?? Number.POSITIVE_INFINITY,
		);

		if (expiresAt <= now) {
			return;
		}

		if (this.cache.size >= TOKEN_CACHE_MAX_ENTRIES) {
			this.evict(now);
		}

		this.cache.set(key, { user, expiresAt });
	}

	/** 만료된 것을 먼저 비우고, 그래도 가득 차 있으면 가장 먼저 넣은 것을 버린다(Map은 삽입 순서를 지킨다) */
	private evict(now: number) {
		for (const [key, entry] of this.cache) {
			if (entry.expiresAt <= now) {
				this.cache.delete(key);
			}
		}

		while (this.cache.size >= TOKEN_CACHE_MAX_ENTRIES) {
			const oldest = this.cache.keys().next().value;

			if (oldest === undefined) {
				break;
			}

			this.cache.delete(oldest);
		}
	}

	private async fetchUser(token: string): Promise<AuthUser> {
		const baseUrl = this.config.get("SUPABASE_URL", { infer: true }) ?? "";
		const anonKey = this.config.get("SUPABASE_ANON_KEY", { infer: true }) ?? "";
		let response: Response;

		try {
			response = await fetch(`${baseUrl.replace(/\/+$/, "")}/auth/v1/user`, {
				headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
				signal: AbortSignal.timeout(GOTRUE_TIMEOUT_MS),
			});
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);

			this.logger.error(`토큰 확인 요청 실패: ${reason}`);

			throw new AuthUnavailableError(`GoTrue 요청 실패 — ${reason}`);
		}

		// 토큰 문제는 4xx로 온다. 429(호출 한도)와 5xx는 토큰 탓이 아니므로 거절로 세지 않는다
		if (response.status === 429 || response.status >= 500) {
			this.logger.error(`토큰 확인 실패: GoTrue status ${response.status}`);

			throw new AuthUnavailableError(`GoTrue status ${response.status}`);
		}

		if (!response.ok) {
			throw new TokenRejectedError(`GoTrue status ${response.status}`);
		}

		const body = (await response.json().catch(() => null)) as {
			id?: unknown;
			email?: unknown;
		} | null;

		if (typeof body?.id !== "string" || !body.id) {
			this.logger.error("토큰 확인 응답에 사용자 id가 없습니다");

			throw new AuthUnavailableError("GoTrue 응답 형식이 예상과 다릅니다");
		}

		return {
			id: body.id,
			email:
				typeof body.email === "string" && body.email.trim()
					? body.email.trim()
					: null,
		};
	}
}
