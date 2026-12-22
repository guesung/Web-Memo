import {
	BadRequestException,
	Body,
	Controller,
	Delete,
	Get,
	Logger,
	NotFoundException,
	Param,
	Patch,
	Post,
	Put,
	Query,
	UseFilters,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { type DbErrorCodes, runDb } from "../common/db-errors.js";
import { InvalidBodyFilter } from "../memos/invalid-body.filter.js";
import {
	type ParseResult,
	parseMemoId,
	parseUrlQuery,
} from "../memos/memo-read-query.js";
import { ApiUserController } from "../openapi/api-docs.js";
import {
	AddFavoritesDto,
	CreateFavoriteDto,
	UpdateFavoriteDto,
} from "./favorite-write.dto.js";
import { FavoritesStore } from "./favorites.store.js";

const ERROR_CODES: DbErrorCodes = {
	invalid: "invalid_favorite",
	conflict: "favorite_duplicate",
};

/** 잘못된 입력은 400 `{ error: "invalid_query", message }` */
const unwrapQuery = <T>(parsed: ParseResult<T>): T => {
	if (!parsed.ok) {
		throw new BadRequestException({
			error: "invalid_query",
			message: parsed.message,
		});
	}

	return parsed.value;
};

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
 * 내 즐겨찾기(URL 북마크). 로그인 사용자(Supabase 액세스 토큰)만 부르고, 소유자는 항상 토큰의 사용자다.
 * @description 클라이언트 `FavoriteService`의 메서드와 1:1이고, 응답은 모두 `{ data }`이며 `data`는 원본 supabase-js 호출 결과의 `data`와 같은 모양이다
 * (행은 snake_case, 파비콘 열만 `favIconUrl`). `page_key`는 주소에서 서버가 계산하므로 본문에 없다.
 * 잘못된 쿼리는 400 `invalid_query`, 잘못된 본문은 400 `invalid_body`·`invalid_favorite`(주소 형식 오류),
 * 같은 페이지가 이미 있으면 409 `{ error: "favorite_duplicate" }`(`isFavoriteDuplicateError`와 같은 경우), 그 밖의 실패는 500 `internal_error`.
 * 고정 경로(`by-url`)는 `:id`보다 앞에 둔다.
 */
@ApiUserController("Favorites")
@Controller("favorites")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class FavoritesController {
	private readonly logger = new Logger(FavoritesController.name);

	constructor(private readonly favoritesStore: FavoritesStore) {}

	/** `getFavorites`: `{ data: Favorite[] }` 최신순 */
	@Get()
	async list(@CurrentUser() user: AuthUser) {
		return runDb(this.logger, "즐겨찾기 조회", ERROR_CODES, async () => ({
			data: await this.favoritesStore.list(user.id),
		}));
	}

	/** `getFavoriteByUrl`: `?url=` → `{ data: Favorite | null }`(원본 maybeSingle) */
	@Get("by-url")
	async byUrl(
		@CurrentUser() user: AuthUser,
		@Query() rawQuery: Record<string, unknown>,
	) {
		const url = unwrapQuery(parseUrlQuery(rawQuery));

		return runDb(this.logger, "즐겨찾기 단건 조회", ERROR_CODES, async () => ({
			data: await this.favoritesStore.findByUrl(user.id, url),
		}));
	}

	/**
	 * `addFavorites`: 본문 `{ favorites: [{ url, title, favIconUrl?, createdAt? }] }`(최대 500) → `{ data: null }`(원본도 데이터를 돌려주지 않는다).
	 * @description 이미 저장된 페이지는 덮어쓰지 않고 그대로 둔다.
	 */
	@Put()
	async addMany(@CurrentUser() user: AuthUser, @Body() body: AddFavoritesDto) {
		return runDb(this.logger, "즐겨찾기 일괄 저장", ERROR_CODES, async () => {
			await this.favoritesStore.addMany(user.id, body.favorites);

			return { data: null };
		});
	}

	/** `addFavorite`: 본문 `{ url, title }` → 201 `{ data: 만든 행 }`(원본 single이라 객체). 이미 있는 페이지면 409 `favorite_duplicate` */
	@Post()
	async create(@CurrentUser() user: AuthUser, @Body() body: CreateFavoriteDto) {
		return runDb(this.logger, "즐겨찾기 추가", ERROR_CODES, async () => ({
			data: await this.favoritesStore.add(user.id, body),
		}));
	}

	/**
	 * `updateFavorite`: 본문 `{ url, title, previousUrl }` → `{ data: 바뀐 행 }`(원본 single이라 객체).
	 * @description 없거나 남의 즐겨찾기면 404 `{ error: "not_found" }`(원본 single이 행 없음을 오류로 돌려주는 것과 같다).
	 */
	@Patch(":id")
	async update(
		@CurrentUser() user: AuthUser,
		@Param("id") rawId: string,
		@Body() body: UpdateFavoriteDto,
	) {
		const id = readId(rawId);
		const row = await runDb(
			this.logger,
			"즐겨찾기 수정",
			ERROR_CODES,
			async () => this.favoritesStore.update(user.id, id, body),
		);

		if (!row) {
			throw new NotFoundException({ error: "not_found" });
		}

		return { data: row };
	}

	/** `removeFavoriteByUrl`: `?url=` → `{ data: null }`. 없으면 아무 일도 없다 */
	@Delete("by-url")
	async removeByUrl(
		@CurrentUser() user: AuthUser,
		@Query() rawQuery: Record<string, unknown>,
	) {
		const url = unwrapQuery(parseUrlQuery(rawQuery));

		return runDb(this.logger, "즐겨찾기 삭제", ERROR_CODES, async () => {
			await this.favoritesStore.removeByUrl(user.id, url);

			return { data: null };
		});
	}

	/** `removeFavoriteById`: `{ data: null }`. 없거나 남의 것이면 아무 일도 없다 */
	@Delete(":id")
	async removeById(@CurrentUser() user: AuthUser, @Param("id") rawId: string) {
		const id = readId(rawId);

		return runDb(this.logger, "즐겨찾기 삭제", ERROR_CODES, async () => {
			await this.favoritesStore.removeById(user.id, id);

			return { data: null };
		});
	}
}
