import { Injectable, Logger } from "@nestjs/common";
import { KakaoApiClient, type KakaoUser } from "./kakao-api.client.js";
import { KakaoAuthError } from "./kakao-auth.error.js";
import {
	SupabaseAdminClient,
	SupabaseAdminError,
} from "./supabase-admin.client.js";

export interface KakaoLoginResult {
	email: string;
	/** 앱이 supabase.auth.verifyOtp({ token_hash, type: "magiclink" })로 세션과 맞바꾸는 값 */
	token: string;
}

const buildProfileMetadata = (kakaoUser: KakaoUser) => ({
	name:
		kakaoUser.properties?.nickname ??
		kakaoUser.kakao_account?.profile?.nickname,
	avatar_url:
		kakaoUser.properties?.profile_image ??
		kakaoUser.kakao_account?.profile?.profile_image_url,
	provider: "kakao",
	kakao_id: String(kakaoUser.id),
});

/**
 * 카카오 access token을 Supabase 세션으로 바꿀 magiclink 토큰으로 교환한다.
 * @description 카카오가 토큰과 이메일을 확인해 준 사용자에게만 토큰을 발급한다. 사용자가 없으면 만들고 다시 발급한다.
 */
@Injectable()
export class KakaoAuthService {
	private readonly logger = new Logger(KakaoAuthService.name);

	constructor(
		private readonly kakao: KakaoApiClient,
		private readonly admin: SupabaseAdminClient,
	) {}

	get isConfigured() {
		return this.admin.isConfigured;
	}

	async login(kakaoAccessToken: string): Promise<KakaoLoginResult> {
		const kakaoUser = await this.kakao.fetchUser(kakaoAccessToken);
		const email = kakaoUser.kakao_account?.email;

		if (!email) {
			throw new KakaoAuthError(400, "Email not available from Kakao account");
		}

		try {
			return { email, token: await this.admin.generateMagicLinkToken(email) };
		} catch (error) {
			// 사용자가 없어 발급이 실패한 경우다(원본 Edge Function과 같이 원인을 가리지 않고 생성 후 재시도한다)
			this.logger.warn(
				`magiclink 발급 실패, 사용자 생성 후 재시도: ${error instanceof Error ? error.message : error}`,
			);
		}

		try {
			await this.admin.createUser({
				email,
				metadata: buildProfileMetadata(kakaoUser),
			});

			return { email, token: await this.admin.generateMagicLinkToken(email) };
		} catch (error) {
			if (error instanceof SupabaseAdminError) {
				throw new KakaoAuthError(500, error.message);
			}

			throw error;
		}
	}
}
