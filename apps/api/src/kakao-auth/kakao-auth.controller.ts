import {
	Body,
	Controller,
	HttpCode,
	HttpException,
	HttpStatus,
	InternalServerErrorException,
	Logger,
	Post,
	ServiceUnavailableException,
} from "@nestjs/common";
import { ApiPublicController } from "../openapi/api-docs.js";
import { KakaoAuthError } from "./kakao-auth.error.js";
import { KakaoAuthService } from "./kakao-auth.service.js";

/**
 * 카카오 로그인. 앱(React Native)이 카카오 SDK로 받은 access token을 보내면 Supabase 세션으로 맞바꿀 토큰을 돌려준다.
 * @description 공개 엔드포인트다(인증 헤더 없음). 요청·응답·에러 형태는 Edge Function kakao-auth와 같다:
 * 성공 `{ email, token }`, 실패 `{ error }`(400·401·500). 브라우저 호출자가 없어 CORS는 열지 않는다.
 */
@ApiPublicController("Auth")
@Controller("auth/kakao")
export class KakaoAuthController {
	private readonly logger = new Logger(KakaoAuthController.name);

	constructor(private readonly kakaoAuthService: KakaoAuthService) {}

	@Post()
	@HttpCode(HttpStatus.OK)
	async login(@Body() body: unknown) {
		const accessToken = (body as { kakao_access_token?: unknown } | null)
			?.kakao_access_token;

		if (typeof accessToken !== "string" || !accessToken) {
			throw new HttpException(
				{ error: "kakao_access_token is required" },
				HttpStatus.BAD_REQUEST,
			);
		}

		// 키가 없으면 카카오에 토큰을 보내기 전에 멈춘다
		if (!this.kakaoAuthService.isConfigured) {
			throw new ServiceUnavailableException({ error: "auth_not_configured" });
		}

		try {
			return await this.kakaoAuthService.login(accessToken);
		} catch (error) {
			if (error instanceof KakaoAuthError) {
				throw new HttpException({ error: error.message }, error.status);
			}

			this.logger.error(
				`카카오 로그인 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({ error: "internal_error" });
		}
	}
}
