import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation.js";

const ADMIN_TIMEOUT_MS = 10_000;

export interface CreateUserInput {
	email: string;
	metadata: Record<string, unknown>;
}

/** GoTrue(Supabase Auth)가 실패하면 그 안내 문구를 담아 던진다 */
export class SupabaseAdminError extends Error {}

/**
 * Supabase Auth Admin REST(`/auth/v1/admin/*`) 호출. service_role 키로 인증한다.
 * @description supabase-js 대신 fetch로 부른다(의존성 추가 없음). 키는 헤더에만 싣고 로그·에러에 남기지 않는다.
 */
@Injectable()
export class SupabaseAdminClient {
	constructor(private readonly config: ConfigService<Env, true>) {}

	/** 빈 문자열도 "없음"으로 본다(GitHub Secret이 비어 env 파일에 적히는 경우) */
	get isConfigured() {
		return Boolean(
			this.config.get("SUPABASE_URL", { infer: true }) &&
				this.config.get("SUPABASE_SERVICE_ROLE_KEY", { infer: true }),
		);
	}

	/** 이메일 사용자의 magiclink 토큰 해시를 만든다. 사용자가 없거나 실패하면 SupabaseAdminError */
	async generateMagicLinkToken(email: string) {
		const body = await this.request("/generate_link", {
			type: "magiclink",
			email,
		});
		const hashedToken = (body as { hashed_token?: unknown }).hashed_token;

		if (typeof hashedToken !== "string" || !hashedToken) {
			throw new SupabaseAdminError("Failed to generate auth link");
		}

		return hashedToken;
	}

	/** 이메일을 확인된 상태로 사용자를 만든다 */
	async createUser({ email, metadata }: CreateUserInput) {
		await this.request("/users", {
			email,
			email_confirm: true,
			user_metadata: metadata,
		});
	}

	private async request(path: string, payload: object): Promise<object> {
		const baseUrl = this.config.get("SUPABASE_URL", { infer: true });
		const serviceRoleKey = this.config.get("SUPABASE_SERVICE_ROLE_KEY", {
			infer: true,
		});

		if (!baseUrl || !serviceRoleKey) {
			throw new SupabaseAdminError("Supabase Admin 설정이 없습니다");
		}

		const response = await fetch(
			`${baseUrl.replace(/\/+$/, "")}/auth/v1/admin${path}`,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					apikey: serviceRoleKey,
					Authorization: `Bearer ${serviceRoleKey}`,
				},
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(ADMIN_TIMEOUT_MS),
			},
		);
		const body = (await response.json().catch(() => ({}))) as Record<
			string,
			unknown
		>;

		if (!response.ok) {
			// GoTrue는 오류 문구를 msg(현행)·message·error_description·error 중 하나에 담는다
			const reason = [
				body.msg,
				body.message,
				body.error_description,
				body.error,
			].find((value): value is string => typeof value === "string" && !!value);

			throw new SupabaseAdminError(
				reason ?? `Supabase Auth Admin 요청 실패 (status ${response.status})`,
			);
		}

		return body;
	}
}
