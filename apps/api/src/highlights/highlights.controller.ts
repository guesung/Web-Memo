import {
	BadRequestException,
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Logger,
	Param,
	Patch,
	Post,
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
import { parseHighlightListQuery } from "./highlight-list-query.js";
import {
	CreateHighlightDto,
	PageKeysDto,
	UpdateHighlightDto,
	UrlsDto,
} from "./highlight-write.dto.js";
import { HighlightsStore } from "./highlights.store.js";

const ERROR_CODES: DbErrorCodes = { invalid: "invalid_highlight" };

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
 * 내 하이라이트. 로그인 사용자(Supabase 액세스 토큰)만 부르고, 소유자는 항상 토큰의 사용자다.
 * @description 클라이언트 `HighlightService`의 메서드와 1:1이고, 응답은 모두 `{ data }`이며 `data`는 원본 supabase-js 호출 결과의 `data`와 같은 모양이다
 * (행은 snake_case, 파비콘 열만 `favIconUrl`). 다른 사용자의 id를 보내도 404가 아니라 원본 RLS처럼 빈 결과(배열은 `[]`, 단건은 `null`)다.
 * `page_key`는 주소에서 서버가 계산하므로 본문에 없다. 주소 목록은 URL이 길어지므로 본문(POST)으로 받는다.
 * 잘못된 쿼리는 400 `invalid_query`, 잘못된 본문은 400 `invalid_body`·`invalid_highlight`(주소 형식 오류·바꿀 필드 없음), 그 밖의 실패는 500 `internal_error`.
 * 고정 경로(`by-url`·`by-urls`·`counts`…)는 `:id`보다 앞에 둔다.
 */
@ApiUserController("Highlights")
@Controller("highlights")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class HighlightsController {
	private readonly logger = new Logger(HighlightsController.name);

	constructor(private readonly highlightsStore: HighlightsStore) {}

	/**
	 * `getHighlightsPaginated`: `?cursorValue&cursorId&limit&searchQuery&color` → `{ data: Highlight[] }` 최신순(생성 시각, id 내림차순).
	 * @description `limit` 기본 20·최대 100. 다음 페이지는 마지막 행의 `created_at`을 `cursorValue`로, `id`를 `cursorId`로 보낸다.
	 */
	@Get()
	async list(
		@CurrentUser() user: AuthUser,
		@Query() rawQuery: Record<string, unknown>,
	) {
		const query = unwrapQuery(parseHighlightListQuery(rawQuery));

		return runDb(
			this.logger,
			"하이라이트 목록 조회",
			ERROR_CODES,
			async () => ({
				data: await this.highlightsStore.list(user.id, query),
			}),
		);
	}

	/** `getHighlightsByUrl`: `?url=` → `{ data: Highlight[] }` 그 페이지의 하이라이트 전부(id 순). 키가 빈 옛 행도 주소로 판정해 포함한다 */
	@Get("by-url")
	async byUrl(
		@CurrentUser() user: AuthUser,
		@Query() rawQuery: Record<string, unknown>,
	) {
		const url = unwrapQuery(parseUrlQuery(rawQuery));

		return runDb(
			this.logger,
			"페이지 하이라이트 조회",
			ERROR_CODES,
			async () => ({
				data: await this.highlightsStore.findByUrl(user.id, url),
			}),
		);
	}

	/** `getHighlightsByUrls`: 본문 `{ urls: string[] }`(최대 500) → `{ data: Highlight[] }` 그 페이지들의 하이라이트(id 순). 주소 형식이 아닌 항목이 있으면 400 `invalid_highlight` */
	@Post("by-urls")
	@HttpCode(HttpStatus.OK)
	async byUrls(@CurrentUser() user: AuthUser, @Body() body: UrlsDto) {
		return runDb(
			this.logger,
			"하이라이트 일괄 조회",
			ERROR_CODES,
			async () => ({
				data: await this.highlightsStore.findByUrls(user.id, body.urls),
			}),
		);
	}

	/**
	 * `getHighlightCounts`(RPC `get_highlight_counts`): 본문 `{ urls: string[] }`(최대 500) → `{ data: { url, count }[] }`.
	 * @description 저장된 원본 URL과 정확히 같은 것만 센다. 개수가 0인 주소는 결과에 없다.
	 */
	@Post("counts")
	@HttpCode(HttpStatus.OK)
	async counts(@CurrentUser() user: AuthUser, @Body() body: UrlsDto) {
		return runDb(
			this.logger,
			"하이라이트 개수 조회",
			ERROR_CODES,
			async () => ({
				data: await this.highlightsStore.countByUrls(user.id, body.urls),
			}),
		);
	}

	/** `getHighlightCountsByPageKeys`: 본문 `{ pageKeys: string[] }`(최대 500) → `{ data: { page_key, count }[] }`. 개수가 0인 키는 결과에 없다 */
	@Post("counts-by-page-keys")
	@HttpCode(HttpStatus.OK)
	async countsByPageKeys(
		@CurrentUser() user: AuthUser,
		@Body() body: PageKeysDto,
	) {
		return runDb(
			this.logger,
			"하이라이트 개수 조회",
			ERROR_CODES,
			async () => ({
				data: await this.highlightsStore.countByPageKeys(
					user.id,
					body.pageKeys,
				),
			}),
		);
	}

	/** `getHighlightById`: `{ data: Highlight | null }`(원본 maybeSingle). 없거나 남의 것이면 null */
	@Get(":id")
	async byId(@CurrentUser() user: AuthUser, @Param("id") rawId: string) {
		const id = readId(rawId);

		return runDb(
			this.logger,
			"하이라이트 단건 조회",
			ERROR_CODES,
			async () => ({
				data: await this.highlightsStore.findById(user.id, id),
			}),
		);
	}

	/**
	 * `insertHighlight`: 본문 `{ url, exact_text, title?, favIconUrl?, prefix_text?, suffix_text?, text_position_start?, color?, note? }` → 201 `{ data: [저장된 행] }`.
	 * @description 소유자는 토큰의 사용자이고 page_key는 url에서 서버가 계산한다(본문의 user_id·page_key는 무시). 이 주소의 메모가 없으면 빈 메모가 함께 만들어진다.
	 */
	@Post()
	async create(
		@CurrentUser() user: AuthUser,
		@Body() body: CreateHighlightDto,
	) {
		return runDb(this.logger, "하이라이트 저장", ERROR_CODES, async () => ({
			data: await this.highlightsStore.insert(user.id, body),
		}));
	}

	/**
	 * `updateHighlight`: 본문 `{ color?, note?, scopeUrl? }` → `{ data: [바뀐 행] }`(없거나 남의 것이거나 scopeUrl이 다르면 빈 배열).
	 * @description `scopeUrl`은 원본 `scope.url`이다(소유자 범위는 항상 토큰의 사용자). 수정 시각은 서버가 찍는다.
	 */
	@Patch(":id")
	async update(
		@CurrentUser() user: AuthUser,
		@Param("id") rawId: string,
		@Body() body: UpdateHighlightDto,
	) {
		const id = readId(rawId);

		return runDb(this.logger, "하이라이트 수정", ERROR_CODES, async () => ({
			data: await this.highlightsStore.update(user.id, id, body),
		}));
	}

	/**
	 * `deleteHighlight`: `?scopeUrl=`(선택) → `{ data: [지운 행] }`(없거나 남의 것이거나 scopeUrl이 다르면 빈 배열).
	 * @description 그 하이라이트로 만든 메모는 남는다.
	 */
	@Delete(":id")
	async remove(
		@CurrentUser() user: AuthUser,
		@Param("id") rawId: string,
		@Query() rawQuery: Record<string, unknown>,
	) {
		const id = readId(rawId);
		const scopeUrl = rawQuery.scopeUrl;

		if (
			scopeUrl !== undefined &&
			(typeof scopeUrl !== "string" ||
				scopeUrl === "" ||
				scopeUrl.length > 4000)
		) {
			throw new BadRequestException({
				error: "invalid_query",
				message: "scopeUrl은 4000자 이하의 문자열 하나여야 합니다",
			});
		}

		return runDb(this.logger, "하이라이트 삭제", ERROR_CODES, async () => ({
			data: await this.highlightsStore.remove(user.id, id, scopeUrl),
		}));
	}
}
