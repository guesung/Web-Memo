import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { AuthUser } from "./auth-user.js";
import {
	AUTH_USER_KEY,
	type AuthenticatedRequest,
} from "./supabase-auth.guard.js";

/**
 * SupabaseAuthGuard가 확인한 현재 사용자. 가드가 없는 라우트에서 쓰면 서버 설정 실수이므로 던진다.
 */
export const CurrentUser = createParamDecorator(
	(_data: unknown, context: ExecutionContext): AuthUser => {
		const user = context.switchToHttp().getRequest<AuthenticatedRequest>()[
			AUTH_USER_KEY
		];

		if (!user) {
			throw new Error("CurrentUser는 SupabaseAuthGuard와 함께 써야 합니다");
		}

		return user;
	},
);

/**
 * `OptionalSupabaseAuthGuard`가 확인한 현재 사용자. 토큰 없이 부른 익명 요청이면 null.
 */
export const OptionalUser = createParamDecorator(
	(_data: unknown, context: ExecutionContext): AuthUser | null =>
		context.switchToHttp().getRequest<AuthenticatedRequest>()[AUTH_USER_KEY] ??
		null,
);
