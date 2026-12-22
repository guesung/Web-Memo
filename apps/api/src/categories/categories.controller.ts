import {
	BadRequestException,
	Body,
	Controller,
	Delete,
	Get,
	Logger,
	Param,
	ParseArrayPipe,
	Patch,
	Post,
	Put,
	UseFilters,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { type DbErrorCodes, runDb } from "../common/db-errors.js";
import { InvalidBodyFilter } from "../memos/invalid-body.filter.js";
import { parseMemoId } from "../memos/memo-read-query.js";
import { ApiUserController } from "../openapi/api-docs.js";
import { CategoriesStore } from "./categories.store.js";
import {
	CreateCategoryDto,
	MAX_CATEGORY_BATCH_SIZE,
	UpdateCategoryDto,
	UpsertCategoryDto,
} from "./category-write.dto.js";

const ERROR_CODES: DbErrorCodes = { invalid: "invalid_category" };

/** 경로의 카테고리 id. 양의 정수가 아니면 400 `{ error: "invalid_query" }` */
const readId = (rawId: string): number => {
	const id = parseMemoId(rawId);

	if (id === null) {
		throw new BadRequestException({
			error: "invalid_query",
			message: "id는 양의 정수여야 합니다",
		});
	}

	return id;
};

/**
 * 내 카테고리. 로그인 사용자(Supabase 액세스 토큰)만 부르고, 소유자는 항상 토큰의 사용자다.
 * @description 클라이언트 `CategoryService`의 메서드와 1:1이다. 응답은 모두 `{ data }`이고 `data`는 원본 supabase-js 호출 결과의 `data`와
 * 같은 모양이다(행은 snake_case, 배열). 다른 사용자의 id를 보내도 404가 아니라 원본 RLS처럼 빈 배열이다.
 * 잘못된 본문은 400 `{ error: "invalid_body" | "invalid_category", message }`, 같은 이름(대소문자 무시)이 있으면 409 `{ error: "conflict" }`,
 * 그 밖의 실패는 500 `{ error: "internal_error" }`.
 */
@ApiUserController("Categories")
@Controller("categories")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class CategoriesController {
	private readonly logger = new Logger(CategoriesController.name);

	constructor(private readonly categoriesStore: CategoriesStore) {}

	/** `getCategories`: `{ data: Category[] }` 최근에 만든 순 */
	@Get()
	async list(@CurrentUser() user: AuthUser) {
		return runDb(this.logger, "카테고리 조회", ERROR_CODES, async () => ({
			data: await this.categoriesStore.list(user.id),
		}));
	}

	/** `insertCategory`: 본문 `{ name, color? }` → 201 `{ data: [만든 행] }` */
	@Post()
	async create(@CurrentUser() user: AuthUser, @Body() body: CreateCategoryDto) {
		return runDb(this.logger, "카테고리 저장", ERROR_CODES, async () => ({
			data: await this.categoriesStore.insert(user.id, body),
		}));
	}

	/** `upsertCategories`: 본문은 배열 `[{ id?, name, color? }]`(최대 100) → `{ data: [저장된 행] }`. 남의 id는 건너뛴다 */
	@Put()
	async upsert(
		@CurrentUser() user: AuthUser,
		@Body(new ParseArrayPipe({ items: UpsertCategoryDto, whitelist: true }))
		body: UpsertCategoryDto[],
	) {
		if (body.length > MAX_CATEGORY_BATCH_SIZE) {
			throw new BadRequestException({
				error: "invalid_body",
				message: `한 번에 ${MAX_CATEGORY_BATCH_SIZE}개까지 저장할 수 있습니다`,
			});
		}

		return runDb(this.logger, "카테고리 일괄 저장", ERROR_CODES, async () => ({
			data: await this.categoriesStore.upsert(user.id, body),
		}));
	}

	/** `updateCategory`: 본문은 바꿀 필드만 `{ name?, color? }` → `{ data: [바뀐 행] }`(없거나 남의 것이면 빈 배열) */
	@Patch(":id")
	async update(
		@CurrentUser() user: AuthUser,
		@Param("id") rawId: string,
		@Body() body: UpdateCategoryDto,
	) {
		const id = readId(rawId);

		return runDb(this.logger, "카테고리 수정", ERROR_CODES, async () => ({
			data: await this.categoriesStore.update(user.id, id, body),
		}));
	}

	/**
	 * `deleteCategory`: `{ data: [지운 행] }`(없거나 남의 것이면 빈 배열).
	 * @description 그 카테고리의 메모는 남고 카테고리만 비워진다.
	 */
	@Delete(":id")
	async remove(@CurrentUser() user: AuthUser, @Param("id") rawId: string) {
		const id = readId(rawId);

		return runDb(this.logger, "카테고리 삭제", ERROR_CODES, async () => ({
			data: await this.categoriesStore.remove(user.id, id),
		}));
	}
}
