import { Controller, Get, Logger, UseGuards } from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { runDb } from "../common/db-errors.js";
import { ApiUserController } from "../openapi/api-docs.js";
import { AdminStore } from "./admin.store.js";

/**
 * 내가 관리자인가. 로그인한 누구나 부르고 관리자가 아니어도 403이 아니라 `{ data: false }`다.
 * @description 클라이언트 `AdminService.checkIsAdmin`(`memo.profiles` 조회)을 옮겼다. `GET /admin/*`(관리자 전용)과 달리 `AdminGuard`를 달지 않는다.
 */
@ApiUserController("Admin")
@Controller("admin/me")
@UseGuards(SupabaseAuthGuard)
export class AdminMeController {
	private readonly logger = new Logger(AdminMeController.name);

	constructor(private readonly adminStore: AdminStore) {}

	/** `checkIsAdmin`: 200 `{ data: boolean }` */
	@Get()
	async check(@CurrentUser() user: AuthUser) {
		return runDb(
			this.logger,
			"관리자 확인",
			{ invalid: "invalid_query" },
			async () => ({
				data: await this.adminStore.isAdmin(user.id),
			}),
		);
	}
}
