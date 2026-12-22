import {
	BadRequestException,
	Controller,
	Get,
	InternalServerErrorException,
	Logger,
	Param,
	Query,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { parseMemoListQuery } from "./memo-list-query.js";
import {
	type ParseResult,
	parseCandidatesQuery,
	parseDomainsQuery,
	parseMemoId,
	parseUrlQuery,
} from "./memo-read-query.js";
import {
	type MemoCandidate,
	type MemoPage,
	type MemoRow,
	MemosStore,
} from "./memos.store.js";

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
 * 다른 사용자의 id를 보내도 404가 아니라 원본 RLS처럼 빈 결과다. 잘못된 쿼리는 400 `{ error: "invalid_query", message }`, 실패는 500 `{ error: "internal_error" }`.
 * 고정 경로(`count`·`all`…)는 `:id`보다 앞에 둔다.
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

	/** DB 오류는 로그에만 남기고 응답에는 내부 정보를 싣지 않는다 */
	private async run<T>(label: string, work: () => Promise<T>): Promise<T> {
		try {
			return await work();
		} catch (error) {
			this.logger.error(
				`${label} 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({ error: "internal_error" });
		}
	}
}
