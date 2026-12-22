import {
	Body,
	Controller,
	HttpCode,
	HttpStatus,
	Logger,
	Post,
	UseFilters,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { type DbErrorCodes, runDb } from "../common/db-errors.js";
import { IdsDto } from "../highlights/highlight-write.dto.js";
import { InvalidBodyFilter } from "../memos/invalid-body.filter.js";
import { ApiUserController } from "../openapi/api-docs.js";
import { CreateHighlightMemoDto } from "./highlight-memo.dto.js";
import { HighlightMemosStore } from "./highlight-memos.store.js";

const ERROR_CODES: DbErrorCodes = {
	invalid: "invalid_highlight_memo",
	notFound: "highlight_not_found",
};

/**
 * 하이라이트로 만든 메모(직접 연결). 로그인 사용자(Supabase 액세스 토큰)만 부르고 토큰의 사용자 것만 다룬다.
 * @description 클라이언트 `HighlightMemoService`의 메서드와 1:1이다. 응답은 `{ data }`이고 `data`는 원본이 돌려주던 값과 같은 모양이다.
 * 잘못된 본문은 400 `invalid_body`, 비어 있는 메모는 400 `invalid_highlight_memo`, 내 것이 아니거나 없는 하이라이트는 404 `highlight_not_found`,
 * 그 밖의 실패는 500 `internal_error`.
 */
@ApiUserController("HighlightMemos")
@Controller("highlight-memos")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class HighlightMemosController {
	private readonly logger = new Logger(HighlightMemosController.name);

	constructor(private readonly highlightMemosStore: HighlightMemosStore) {}

	/**
	 * `create`: 본문 `{ highlightId, memo }` → 200 `{ data: { memo_id, highlight_id, created, deleted_at } }`.
	 * @description 이미 이 하이라이트로 만든 메모가 있으면 새로 만들지 않고 그 메모를 돌려준다(`created: false`, 휴지통이면 `deleted_at`에 시각).
	 * 만들어도 200이다 — 두 경우를 `created`로 구분한다.
	 */
	@Post()
	@HttpCode(HttpStatus.OK)
	async create(
		@CurrentUser() user: AuthUser,
		@Body() body: CreateHighlightMemoDto,
	) {
		return runDb(
			this.logger,
			"하이라이트 메모 생성",
			ERROR_CODES,
			async () => ({
				data: await this.highlightMemosStore.create(
					user.id,
					body.highlightId,
					body.memo,
				),
			}),
		);
	}

	/** `getByHighlightIds`: 본문 `{ ids: number[] }`(최대 500) → `{ data: HighlightMemoLink[] }` 메모 id 순 */
	@Post("by-highlights")
	@HttpCode(HttpStatus.OK)
	async byHighlights(@CurrentUser() user: AuthUser, @Body() body: IdsDto) {
		return runDb(
			this.logger,
			"하이라이트 메모 조회",
			ERROR_CODES,
			async () => ({
				data: await this.highlightMemosStore.findByHighlightIds(
					user.id,
					body.ids,
				),
			}),
		);
	}

	/** `getByMemoIds`: 본문 `{ ids: number[] }`(최대 500) → `{ data: HighlightMemoLink[] }` 메모 id 순 */
	@Post("by-memos")
	@HttpCode(HttpStatus.OK)
	async byMemos(@CurrentUser() user: AuthUser, @Body() body: IdsDto) {
		return runDb(
			this.logger,
			"하이라이트 메모 조회",
			ERROR_CODES,
			async () => ({
				data: await this.highlightMemosStore.findByMemoIds(user.id, body.ids),
			}),
		);
	}
}
