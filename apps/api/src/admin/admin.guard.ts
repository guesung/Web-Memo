import {
	type CanActivate,
	type ExecutionContext,
	ForbiddenException,
	Injectable,
	InternalServerErrorException,
	Logger,
} from "@nestjs/common";
import {
	AUTH_USER_KEY,
	type AuthenticatedRequest,
} from "../auth/supabase-auth.guard.js";
import { AdminStore } from "./admin.store.js";

/**
 * 관리자만 통과시킨다. 반드시 `SupabaseAuthGuard` 뒤에 둔다(`@UseGuards(SupabaseAuthGuard, AdminGuard)`).
 * @description 판정 기준은 원본 관리자 RPC와 같은 `memo.profiles.role = 'admin'`이고 DB의 `memo.is_admin_for_user`가 갖는다.
 * 응답: 관리자가 아니면 403 `{ error: "forbidden" }`, 판정을 못 하면 500 `{ error: "internal_error" }`(관리자가 아닌 것으로 취급하지 않는다).
 */
@Injectable()
export class AdminGuard implements CanActivate {
	private readonly logger = new Logger(AdminGuard.name);

	constructor(private readonly adminStore: AdminStore) {}

	async canActivate(context: ExecutionContext) {
		const user = context.switchToHttp().getRequest<AuthenticatedRequest>()[
			AUTH_USER_KEY
		];

		if (!user) {
			throw new Error("AdminGuard는 SupabaseAuthGuard 뒤에 써야 합니다");
		}

		let isAdmin: boolean;

		try {
			isAdmin = await this.adminStore.isAdmin(user.id);
		} catch (error) {
			this.logger.error(
				`관리자 판정 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({ error: "internal_error" });
		}

		if (!isAdmin) {
			throw new ForbiddenException({ error: "forbidden" });
		}

		return true;
	}
}
