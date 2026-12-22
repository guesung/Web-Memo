import { Injectable } from "@nestjs/common";
import { KakaoAuthError } from "./kakao-auth.error.js";

const KAKAO_USER_URL = "https://kapi.kakao.com/v2/user/me";
const KAKAO_TIMEOUT_MS = 10_000;

/** 카카오 사용자 정보 중 로그인에 쓰는 부분 */
export interface KakaoUser {
	id: number | string;
	properties?: { nickname?: string; profile_image?: string };
	kakao_account?: {
		email?: string;
		profile?: { nickname?: string; profile_image_url?: string };
	};
}

/** 카카오 API 호출은 여기 한 곳이다. 응답 형태가 바뀌면 이 파일만 고친다 */
@Injectable()
export class KakaoApiClient {
	/** 토큰이 유효하지 않으면 401(Invalid Kakao token). 카카오에 닿지 못하면 그대로 던져 500이 된다 */
	async fetchUser(accessToken: string): Promise<KakaoUser> {
		const response = await fetch(KAKAO_USER_URL, {
			headers: { Authorization: `Bearer ${accessToken}` },
			signal: AbortSignal.timeout(KAKAO_TIMEOUT_MS),
		});

		if (!response.ok) {
			throw new KakaoAuthError(401, "Invalid Kakao token");
		}

		return (await response.json()) as KakaoUser;
	}
}
