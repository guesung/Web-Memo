import {
	type CanActivate,
	type ExecutionContext,
	Injectable,
	ServiceUnavailableException,
	UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import {
	AuthUnavailableError,
	type AuthUser,
	TokenRejectedError,
} from "./auth-user.js";
import { SupabaseTokenVerifier } from "./supabase-token-verifier.service.js";

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

/** 가드가 확인한 사용자를 요청에 붙여 두는 속성 이름. 읽을 때는 @CurrentUser()를 쓴다 */
export const AUTH_USER_KEY = "authUser";

export type AuthenticatedRequest = Request & { [AUTH_USER_KEY]?: AuthUser };

/**
 * `Authorization: Bearer <Supabase access_token>`을 확인해 요청에 현재 사용자를 붙인다.
 * @description 응답: 토큰이 없거나 거절되면 401 `{ error: "unauthorized" }`, Auth 서버를 확인할 수 없거나
 * 설정이 없으면 503 `{ error: "auth_unavailable" }`. 인증이 필요한 컨트롤러에 `@UseGuards(SupabaseAuthGuard)`를 단다.
 */
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
	constructor(private readonly verifier: SupabaseTokenVerifier) {}

	async canActivate(context: ExecutionContext) {
		const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
		const token = BEARER_PATTERN.exec(
			request.header("authorization") ?? "",
		)?.[1];

		if (!token) {
			throw new UnauthorizedException({ error: "unauthorized" });
		}

		try {
			request[AUTH_USER_KEY] = await this.verifier.verify(token);
		} catch (error) {
			if (error instanceof TokenRejectedError) {
				throw new UnauthorizedException({ error: "unauthorized" });
			}

			if (error instanceof AuthUnavailableError) {
				throw new ServiceUnavailableException({ error: "auth_unavailable" });
			}

			throw error;
		}

		return true;
	}
}
