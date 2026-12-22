import {
	BadRequestException,
	Controller,
	Get,
	InternalServerErrorException,
	Logger,
	Query,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { parseMemoListQuery } from "./memo-list-query.js";
import { type MemoPage, MemosStore } from "./memos.store.js";

/**
 * 내 메모. 로그인 사용자(Supabase 액세스 토큰)만 부르고, 응답에는 토큰의 사용자 메모만 담긴다.
 */
@Controller("memos")
@UseGuards(SupabaseAuthGuard)
export class MemosController {
	private readonly logger = new Logger(MemosController.name);

	constructor(private readonly memosStore: MemosStore) {}

	/**
	 * 내 메모 목록(삭제하지 않은 것). 쿼리 의미는 클라이언트 `getMemosPaginated`와 같다.
	 * @description 응답 `{ data: Memo[], count: number | null }`. count는 `withCount`(기본 true)일 때만 숫자다.
	 * 잘못된 쿼리는 400 `{ error: "invalid_query", message }`.
	 */
	@Get()
	async list(
		@CurrentUser() user: AuthUser,
		@Query() rawQuery: Record<string, unknown>,
	): Promise<MemoPage> {
		const parsed = parseMemoListQuery(rawQuery);

		if (!parsed.ok) {
			throw new BadRequestException({
				error: "invalid_query",
				message: parsed.message,
			});
		}

		try {
			return await this.memosStore.list(user.id, parsed.query);
		} catch (error) {
			this.logger.error(
				`메모 목록 조회 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({ error: "internal_error" });
		}
	}
}
