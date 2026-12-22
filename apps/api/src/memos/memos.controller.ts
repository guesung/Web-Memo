import {
	BadRequestException,
	Body,
	ConflictException,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	InternalServerErrorException,
	Logger,
	Param,
	ParseArrayPipe,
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
import { ApiUserController } from "../openapi/api-docs.js";
import { InvalidBodyFilter } from "./invalid-body.filter.js";
import { parseMemoListQuery } from "./memo-list-query.js";
import {
	type ParseResult,
	parseCandidatesQuery,
	parseDomainsQuery,
	parseMemoId,
	parseUrlQuery,
} from "./memo-read-query.js";
import {
	CreateMemoDto,
	MAX_BATCH_SIZE,
	MemoIdsDto,
	UpdateMemoDto,
	UpsertMemoDto,
} from "./memo-write.dto.js";
import { InvalidMemoError } from "./memo-write-payload.js";
import {
	type MemoCandidate,
	type MemoPage,
	type MemoRow,
	MemosStore,
} from "./memos.store.js";
import { readSqlState } from "./sql-state.js";

/** 잘못된 입력은 400 `{ error: "invalid_query", message }`. 값 검사 결과를 값으로 바꾼다 */
const unwrapQuery = <T>(parsed: ParseResult<T>): T => {
	if (!parsed.ok) {
		throw new BadRequestException({
			error: "invalid_query",
			message: parsed.message,
		});
	}

	return parsed.value;
};

/**
 * 내 메모. 로그인 사용자(Supabase 액세스 토큰)만 부르고, 응답에는 토큰의 사용자 메모만 담긴다.
 * @description 응답은 모두 `{ data }`이고 `data`는 원본 supabase-js 호출 결과의 `data`와 같은 모양이다(snake_case, 카테고리 조인 포함).
 * 다른 사용자의 id를 보내도 404가 아니라 원본 RLS처럼 빈 결과다. 잘못된 쿼리·본문은 400 `{ error: "invalid_query" | "invalid_body" | "invalid_memo", message }`,
 * 저장할 수 없는 값(필수 값 누락·없는 카테고리)은 400 `invalid_memo`, 그 밖의 실패는 500 `{ error: "internal_error" }`.
 * 고정 경로(`count`·`all`…)는 `:id`보다 앞에 둔다.
 */
@ApiUserController("Memos")
@Controller("memos")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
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

		return this.run("메모 목록 조회", () =>
			this.memosStore.list(user.id, parsed.query),
		);
	}

	/** `getMyMemoCount`: `{ data: number }` */
	@Get("count")
	async count(@CurrentUser() user: AuthUser) {
		return this.run("메모 개수 조회", async () => ({
			data: await this.memosStore.countMine(user.id),
		}));
	}

	/** `getMemoByUrl`: `?url=` → `{ data: Memo[] }` 같은 페이지의 메모, 최근 수정 순 */
	@Get("by-url")
	async byUrl(
		@CurrentUser() user: AuthUser,
		@Query() rawQuery: Record<string, unknown>,
	) {
		const url = unwrapQuery(parseUrlQuery(rawQuery));

		return this.run("같은 페이지 메모 조회", async () => ({
			data: await this.memosStore.findByUrl(user.id, url),
		}));
	}

	/** `getMemosBySamePath`: `?url=` → `{ data: Memo[] }` 쿼리만 다른 주소를 포함한 같은 경로의 메모 */
	@Get("same-path")
	async samePath(
		@CurrentUser() user: AuthUser,
		@Query() rawQuery: Record<string, unknown>,
	) {
		const url = unwrapQuery(parseUrlQuery(rawQuery));

		return this.run("같은 경로 메모 조회", async () => ({
			data: await this.memosStore.findBySamePath(user.id, url),
		}));
	}

	/** `getMemos`: `{ data: Memo[] }` 최근 수정 순 최대 2000건 */
	@Get("all")
	async all(@CurrentUser() user: AuthUser) {
		return this.run("메모 전체 조회", async () => ({
			data: await this.memosStore.findAll(user.id),
		}));
	}

	/** `getMemoDomains`: `?category&isWish&isStar&isReading` → `{ data: string[] }` 이름순 도메인 */
	@Get("domains")
	async domains(
		@CurrentUser() user: AuthUser,
		@Query() rawQuery: Record<string, unknown>,
	) {
		const filters = unwrapQuery(parseDomainsQuery(rawQuery));

		return this.run("도메인 목록 조회", async () => ({
			data: await this.memosStore.listDomains(user.id, filters),
		}));
	}

	/** 과거 메모 판정 후보(`getMemoPage`): `?offset&limit&urlPattern` → `{ data: { id, title, url, favIconUrl, updated_at }[] }` */
	@Get("candidates")
	async candidates(
		@CurrentUser() user: AuthUser,
		@Query() rawQuery: Record<string, unknown>,
	): Promise<{ data: MemoCandidate[] }> {
		const query = unwrapQuery(parseCandidatesQuery(rawQuery));

		return this.run("과거 메모 후보 조회", async () => ({
			data: await this.memosStore.listCandidates(user.id, query),
		}));
	}

	/** `getDeletedMemos`: `{ data: Memo[] }` 휴지통의 메모, 최근에 버린 순 */
	@Get("trash")
	async trash(@CurrentUser() user: AuthUser) {
		return this.run("휴지통 조회", async () => ({
			data: await this.memosStore.listTrash(user.id),
		}));
	}

	/** `getMemoById`: `{ data: Memo[] }` 원본처럼 배열이다(없거나 남의 메모면 빈 배열) */
	@Get(":id")
	async byId(
		@CurrentUser() user: AuthUser,
		@Param("id") rawId: string,
	): Promise<{ data: MemoRow[] }> {
		const id = parseMemoId(rawId);

		if (id === null) {
			throw new BadRequestException({
				error: "invalid_query",
				message: "id는 양의 정수여야 합니다",
			});
		}

		return this.run("메모 단건 조회", async () => ({
			data: await this.memosStore.findById(user.id, id),
		}));
	}

	/**
	 * `insertMemo`: 새 메모 저장. 본문 `{ title, url, memo, ...선택 필드 }` → 201 `{ data: [저장된 행] }`.
	 * @description 소유자는 항상 토큰의 사용자이고 page_key는 url에서 서버가 계산한다. 본문의 user_id·page_key는 무시한다.
	 */
	@Post()
	async create(@CurrentUser() user: AuthUser, @Body() body: CreateMemoDto) {
		return this.run("메모 저장", async () => ({
			data: await this.memosStore.insert(user.id, body),
		}));
	}

	/**
	 * `upsertMemos`: 메모 여러 개를 id 기준으로 저장. 본문은 배열(최대 500) → `{ data: [저장된 행] }`.
	 * @description 행에 붙은 `category` 객체는 `category_id`로 바꿔 저장한다. 남의 id는 건너뛰어 응답에 나오지 않는다.
	 */
	@Put()
	async upsert(
		@CurrentUser() user: AuthUser,
		@Body(new ParseArrayPipe({ items: UpsertMemoDto, whitelist: true }))
		body: UpsertMemoDto[],
	) {
		if (body.length > MAX_BATCH_SIZE) {
			throw new BadRequestException({
				error: "invalid_body",
				message: `한 번에 ${MAX_BATCH_SIZE}개까지 저장할 수 있습니다`,
			});
		}

		return this.run("메모 일괄 저장", async () => ({
			data: await this.memosStore.upsert(user.id, body),
		}));
	}

	/**
	 * `deleteMemo`·`deleteMemos`: 휴지통으로 보낸다. 본문 `{ ids: number[] }` → `{ data: [바뀐 행] }`.
	 * @description 행을 지우지 않고 deleted_at만 찍는다. 완전히 지우는 것은 `DELETE /memos/permanent`다.
	 */
	@Delete()
	async remove(@CurrentUser() user: AuthUser, @Body() body: MemoIdsDto) {
		return this.run("메모 삭제", async () => ({
			data: await this.memosStore.softDelete(user.id, body.ids),
		}));
	}

	/**
	 * `updateMemo`: 메모 한 건의 필드 수정. 본문은 바꿀 필드만 → `{ data: [바뀐 행] }`(없거나 남의 메모면 빈 배열).
	 */
	@Patch(":id")
	async update(
		@CurrentUser() user: AuthUser,
		@Param("id") rawId: string,
		@Body() body: UpdateMemoDto,
	) {
		const id = parseMemoId(rawId);

		if (id === null) {
			throw new BadRequestException({
				error: "invalid_query",
				message: "id는 양의 정수여야 합니다",
			});
		}

		return this.run("메모 수정", async () => ({
			data: await this.memosStore.update(user.id, id, body),
		}));
	}

	/** `restoreMemos`: 휴지통의 메모를 되살린다. 본문 `{ ids: number[] }` → `{ data: [바뀐 행] }` */
	@Post("restore")
	@HttpCode(HttpStatus.OK)
	async restore(@CurrentUser() user: AuthUser, @Body() body: MemoIdsDto) {
		return this.run("메모 복구", async () => ({
			data: await this.memosStore.restore(user.id, body.ids),
		}));
	}

	/**
	 * `deleteMemosPermanently`: 휴지통의 메모를 완전히 지운다(되돌릴 수 없다). 본문 `{ ids: number[] }` → `{ data: [지운 행] }`.
	 * @description 휴지통에 있지 않은 메모는 id를 보내도 지우지 않는다.
	 */
	@Delete("permanent")
	async removePermanently(
		@CurrentUser() user: AuthUser,
		@Body() body: MemoIdsDto,
	) {
		return this.run("메모 영구 삭제", async () => ({
			data: await this.memosStore.deletePermanently(user.id, body.ids),
		}));
	}

	/**
	 * 저장할 수 없는 값은 400, 그 밖의 DB 오류는 로그에만 남기고 500으로 답한다(응답에 내부 정보를 싣지 않는다).
	 * @description Postgres SQLSTATE: 22xxx(값 형식)·23502(NOT NULL)·23503(없는 카테고리) → 400 `invalid_memo`.
	 */
	private async run<T>(label: string, work: () => Promise<T>): Promise<T> {
		try {
			return await work();
		} catch (error) {
			if (error instanceof InvalidMemoError) {
				throw new BadRequestException({
					error: "invalid_memo",
					message: error.message,
				});
			}

			const sqlState = readSqlState(error);

			if (
				sqlState &&
				(sqlState.startsWith("22") ||
					sqlState === "23502" ||
					sqlState === "23503")
			) {
				throw new BadRequestException({
					error: "invalid_memo",
					message: "저장할 수 없는 값이 들어 있습니다",
				});
			}

			if (sqlState === "23505") {
				throw new ConflictException({ error: "conflict" });
			}

			this.logger.error(
				`${label} 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({ error: "internal_error" });
		}
	}
}
