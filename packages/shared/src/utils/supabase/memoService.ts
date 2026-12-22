import { API_SERVER, SUPABASE } from "../../constants";
import type {
	GetMemoResponse,
	MemoRow,
	MemoSupabaseClient,
	MemoTable,
} from "../../types";
import { type IFRequestApiOptions, requestApi } from "../apiServer";
import { getMemoSearchFilter } from "../memoSearchFilter";
import type { IFMemoStore } from "../memoStore/memoStore";
import {
	getDomainFromUrl,
	getDomainUrlPattern,
	getLegacyUrlPrefixPattern,
	getPageKey,
	getPathKey,
	toLikePrefixPattern,
} from "../Url";
import { fetchAllByPageKeyBatched } from "./fetchAllByPageKeyBatched";

/** 도메인 목록을 만들 때 한 번에 읽는 메모 수. */
const MEMO_DOMAIN_BATCH_SIZE = 1000;

/** 도메인 목록을 만들 때 읽는 최대 횟수. 이를 넘는 오래된 메모의 도메인은 목록에서 빠진다. */
const MEMO_DOMAIN_MAX_BATCHES = 5;

/**
 * 문자열 값에서 NUL(U+0000)을 지운다.
 * @description Postgres 문자열 컬럼은 NUL을 담지 못해 PostgREST가 22P05 "unsupported Unicode escape sequence"로
 * 저장 전체를 거절한다. 인코딩이 깨진 PDF 제목이나 PDF에서 붙여넣은 본문에 섞여 들어오며, 보이지 않는 문자라 지워도
 * 사용자가 보는 내용은 같다.
 */
const removeNullCharacters = <T extends object>(row: T): T =>
	Object.fromEntries(
		Object.entries(row).map(([key, value]) => [
			key,
			typeof value === "string" ? value.replaceAll("\u0000", "") : value,
		]),
	) as T;

/** 날짜 정렬에서 같은 시각의 메모까지 이어 읽는 복합 커서. */
export interface IFMemoPageCursor {
	value: string | null;
	id: MemoRow["id"];
}

/** 메모 페이지 조회 조건. */
export interface IFGetMemosPaginatedParams {
	cursor?: string | IFMemoPageCursor;
	limit?: number;
	category?: string;
	isWish?: boolean;
	isStar?: boolean;
	isReading?: boolean;
	searchQuery?: string;
	/** 도메인 하나로 거른다. `parseDomainFilter`를 거친 값이어야 한다. */
	domain?: string;
	sortBy?: "updated_at" | "created_at" | "title";
	/** 전체 개수(`count`)를 함께 센다. 다음 페이지처럼 개수가 필요 없으면 끄면 COUNT 쿼리를 건너뛴다. */
	withCount?: boolean;
}

/**
 * 커서를 `GET /memos`의 쿼리로 바꾼다.
 * @description 문자열 커서는 `cursor`, 복합 커서는 `cursorValue`·`cursorId`다. 정렬 값이 null이면 `cursorId`만 보낸다.
 * 시각 문자열은 Date로 바꾸지 않고 그대로 보내 마이크로초를 지킨다.
 */
const toCursorQuery = (cursor: IFGetMemosPaginatedParams["cursor"]) => {
	if (!cursor) {
		return {};
	}
	if (typeof cursor === "string") {
		return { cursor };
	}

	return { cursorValue: cursor.value, cursorId: cursor.id };
};

/** 메모 도메인 목록을 거르는 조건 */
interface IFGetMemoDomainsParams {
	category?: string;
	isWish?: boolean;
	isStar?: boolean;
	isReading?: boolean;
}

/** 메모 API 응답을 supabase-js 결과 모양(`{ data, error }`)으로 맞춘 것. 실패는 던지지 않고 `error`에 담는다. */
type TMemoApiResult<TData> =
	| { data: TData; error: null }
	| { data: null; error: Error };

/**
 * 메모 조회와 저장 및 휴지통 작업을 처리한다.
 * @description `API_SERVER.dataApi.memo`가 켜져 있으면 API 서버(`/memos`)로, 꺼져 있으면 Supabase로 처리한다.
 * (`getMemosPaginated`는 별도 플래그 `memoList`를 따른다.)
 * 두 경로 모두 supabase-js와 같은 `{ data, error }`를 돌려준다. 다만 `getMyMemoCount`는 원래처럼 실패하면 던진다.
 */
export class MemoService implements IFMemoStore {
	readonly kind = "remote" as const;
	supabaseClient: MemoSupabaseClient;

	constructor(supabaseClient: MemoSupabaseClient) {
		this.supabaseClient = supabaseClient;
	}

	private insertMemoFromSupabase = async (request: MemoTable["Insert"]) => {
		const row = removeNullCharacters(request);
		return this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.insert({ ...row, page_key: getPageKey(row.url) })
			.select();
	};

	/**
	 * 내 삭제되지 않은 메모 개수를 센다.
	 * @description 행은 가져오지 않고 개수만 받는다. 조회에 실패하면 던진다.
	 */
	private getMyMemoCountFromSupabase = async (userId: string) => {
		const { count, error } = await this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.select("id", { count: "exact", head: true })
			.is("deleted_at", null)
			.eq("user_id", userId);

		if (error) {
			throw error;
		}

		return count ?? 0;
	};

	/**
	 * 같은 페이지의 메모 후보를 최근 수정 순으로 모두 조회한다.
	 * @description 키가 비어 있는 옛 행은 원본 URL 접두로 서버에서 먼저 좁힌다. 키가 있는 행도 같은 접두를
	 * 가지므로 조건을 공통으로 건다.
	 */
	private getMemoByUrlFromSupabase = async (url: string) => {
		const pageKey = getPageKey(url);
		const { data, error } = await fetchAllByPageKeyBatched<GetMemoResponse>({
			fetchBatch: (lastId, batchSize) =>
				this.supabaseClient
					.schema(SUPABASE.table.memo)
					.from(SUPABASE.table.memo)
					.select("*, category(id, name, color)")
					.is("deleted_at", null)
					.in("page_key", [pageKey, ""])
					.like("url", getLegacyUrlPrefixPattern(pageKey))
					.gt("id", lastId)
					.order("id", { ascending: true })
					.limit(batchSize),
			matches: (memo) => {
				try {
					return (memo.page_key || getPageKey(memo.url)) === pageKey;
				} catch {
					return false;
				}
			},
		});
		if (error) {
			return { data: null, error };
		}
		const memos = data ?? [];
		memos.sort((first, second) => {
			const dateDifference = (second.updated_at ?? "").localeCompare(
				first.updated_at ?? "",
			);
			return dateDifference || second.id - first.id;
		});
		return { data: memos, error: null };
	};

	/**
	 * 쿼리만 다른 주소까지 포함해 같은 경로의 메모 후보를 최근 수정 순으로 모두 조회한다.
	 * @description `page_key`가 경로로 시작하는 행과, 아직 키가 없지만 원본 URL이 경로로 시작하는 옛 행을 읽고,
	 * JS에서 경로 키를 다시 비교해 `/a`가 `/ab`를 잡거나 LIKE 와일드카드가 섞여 넓게 잡힌 행을 걸러 낸다.
	 */
	private getMemosBySamePathFromSupabase = async (url: string) => {
		const pathKey = getPathKey(url);
		const pathPattern = toLikePrefixPattern(pathKey);
		// 두 조회는 서로 기다릴 이유가 없다. 차례로 부르면 사이드 패널 입력창이 왕복 한 번만큼 더 잠긴다.
		const results = await Promise.all(
			(["like", "empty"] as const).map((pageKeyFilter) =>
				fetchAllByPageKeyBatched<GetMemoResponse>({
					fetchBatch: (lastId, batchSize) => {
						const baseQuery = this.supabaseClient
							.schema(SUPABASE.table.memo)
							.from(SUPABASE.table.memo)
							.select("*, category(id, name, color)")
							.is("deleted_at", null);
						const filteredQuery =
							pageKeyFilter === "like"
								? baseQuery.like("page_key", pathPattern)
								: baseQuery.eq("page_key", "").like("url", pathPattern);
						return filteredQuery
							.gt("id", lastId)
							.order("id", { ascending: true })
							.limit(batchSize);
					},
					matches: (memo) => {
						try {
							return getPathKey(memo.page_key || memo.url) === pathKey;
						} catch {
							return false;
						}
					},
				}),
			),
		);
		const failed = results.find((result) => result.error);
		if (failed) {
			return { data: null, error: failed.error };
		}
		const memos = results.flatMap((result) => result.data ?? []);
		// 두 조회는 실제 DB에서 겹치지 않지만, 필터를 무시하는 목에서도 한 메모가 두 번 나오지 않게 한다.
		const uniqueMemos = Array.from(
			new Map(memos.map((memo) => [memo.id, memo])).values(),
		);
		uniqueMemos.sort((first, second) => {
			const dateDifference = (second.updated_at ?? "").localeCompare(
				first.updated_at ?? "",
			);
			return dateDifference || second.id - first.id;
		});
		return { data: uniqueMemos, error: null };
	};

	private getMemoByIdFromSupabase = async (id: number) =>
		this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.select("*, category(id, name, color)")
			.is("deleted_at", null)
			.eq("id", id);

	private upsertMemosFromSupabase = async (request: GetMemoResponse[]) => {
		const requestMapped = request.map(({ category, ...rest }) =>
			removeNullCharacters({
				...rest,
				category_id: category?.id ?? rest.category_id,
			}),
		);
		return this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.upsert(requestMapped)
			.select();
	};
	/**
	 * @deprecated Use getMemosPaginated for better performance.
	 * This method fetches up to 2000 records at once which is inefficient.
	 */
	/** `GetMemoResponse`의 원천 타입이라 `private`을 붙이지 않는다. 서비스 밖에서 부르지 않는다. */
	getMemosFromSupabase = async () => {
		const [firstBatch, secondBatch] = await Promise.all([
			this.supabaseClient
				.schema(SUPABASE.table.memo)
				.from(SUPABASE.table.memo)
				.select("*, category(id, name, color)")
				.is("deleted_at", null)
				.order("updated_at", { ascending: false })
				.range(0, 999),
			this.supabaseClient
				.schema(SUPABASE.table.memo)
				.from(SUPABASE.table.memo)
				.select("*, category(id, name, color)")
				.is("deleted_at", null)
				.order("updated_at", { ascending: false })
				.range(1000, 1999),
			this.supabaseClient
				.schema(SUPABASE.table.memo)
				.from(SUPABASE.table.memo)
				.select("*, category(id, name, color)")
				.is("deleted_at", null)
				.order("updated_at", { ascending: false })
				.range(2000, 2999),
			this.supabaseClient
				.schema(SUPABASE.table.memo)
				.from(SUPABASE.table.memo)
				.select("*, category(id, name, color)")
				.is("deleted_at", null)
				.order("updated_at", { ascending: false })
				.range(3000, 3999),
		]);
		const data = [...(firstBatch?.data ?? []), ...(secondBatch?.data ?? [])];
		return { ...firstBatch, data };
	};

	insertMemo = (request: MemoTable["Insert"]) =>
		API_SERVER.dataApi.memo
			? this.insertMemoFromApi(request)
			: this.insertMemoFromSupabase(request);

	getMyMemoCount = (userId: string) =>
		API_SERVER.dataApi.memo
			? this.getMyMemoCountFromApi()
			: this.getMyMemoCountFromSupabase(userId);

	getMemoByUrl = (url: string) =>
		API_SERVER.dataApi.memo
			? this.requestMemoApi<GetMemoResponse[]>("/memos/by-url", {
					query: { url },
				})
			: this.getMemoByUrlFromSupabase(url);

	getMemosBySamePath = (url: string) =>
		API_SERVER.dataApi.memo
			? this.requestMemoApi<GetMemoResponse[]>("/memos/same-path", {
					query: { url },
				})
			: this.getMemosBySamePathFromSupabase(url);

	getMemoById = (id: number) =>
		API_SERVER.dataApi.memo
			? this.requestMemoApi<GetMemoResponse[]>(`/memos/${id}`)
			: this.getMemoByIdFromSupabase(id);

	upsertMemos = (request: GetMemoResponse[]) =>
		API_SERVER.dataApi.memo
			? this.upsertMemosFromApi(request)
			: this.upsertMemosFromSupabase(request);

	/** @deprecated Use getMemosPaginated for better performance. */
	getMemos = () =>
		API_SERVER.dataApi.memo
			? this.requestMemoApi<GetMemoResponse[]>("/memos/all")
			: this.getMemosFromSupabase();

	getMemoDomains = (params: IFGetMemoDomainsParams = {}) =>
		API_SERVER.dataApi.memo
			? this.requestMemoApi<string[]>("/memos/domains", {
					query: {
						category: params.category,
						isWish: params.isWish,
						isStar: params.isStar,
						isReading: params.isReading,
					},
				})
			: this.getMemoDomainsFromSupabase(params);

	updateMemo = (params: { id: MemoRow["id"]; request: MemoTable["Update"] }) =>
		API_SERVER.dataApi.memo
			? this.updateMemoFromApi(params)
			: this.updateMemoFromSupabase(params);

	/** 메모 여러 개를 휴지통으로 보낸다 */
	deleteMemos = (idList: MemoRow["id"][]) =>
		API_SERVER.dataApi.memo
			? this.requestMemoApi<MemoRow[]>("/memos", {
					method: "DELETE",
					body: { ids: idList },
				})
			: this.deleteMemosFromSupabase(idList);

	getDeletedMemos = () =>
		API_SERVER.dataApi.memo
			? this.requestMemoApi<GetMemoResponse[]>("/memos/trash")
			: this.getDeletedMemosFromSupabase();

	/** 휴지통의 메모를 되살린다 */
	restoreMemos = (idList: MemoRow["id"][]) =>
		API_SERVER.dataApi.memo
			? this.requestMemoApi<MemoRow[]>("/memos/restore", {
					method: "POST",
					body: { ids: idList },
				})
			: this.restoreMemosFromSupabase(idList);

	deleteMemosPermanently = (idList: MemoRow["id"][]) =>
		API_SERVER.dataApi.memo
			? this.requestMemoApi<MemoRow[]>("/memos/permanent", {
					method: "DELETE",
					body: { ids: idList },
				})
			: this.deleteMemosPermanentlyFromSupabase(idList);

	private requestMemoApi = async <TData>(
		path: string,
		options?: IFRequestApiOptions,
	): Promise<TMemoApiResult<TData>> => {
		try {
			const { data } = await requestApi<{ data: TData }>(
				this.supabaseClient,
				path,
				options,
			);

			return { data, error: null };
		} catch (error) {
			return {
				data: null,
				error: error instanceof Error ? error : new Error(String(error)),
			};
		}
	};

	/** `page_key`·`user_id`는 서버가 정하므로 보내지 않는다. */
	private insertMemoFromApi = (request: MemoTable["Insert"]) => {
		const { page_key: _pageKey, user_id: _userId, ...row } = request;

		return this.requestMemoApi<MemoRow[]>("/memos", {
			method: "POST",
			body: removeNullCharacters(row),
		});
	};

	private getMyMemoCountFromApi = async () => {
		const { data } = await requestApi<{ data: number }>(
			this.supabaseClient,
			"/memos/count",
		);

		return data;
	};

	/** 조인 결과 `category`는 `{ id }`만 보내 서버가 `category_id`로 저장하게 한다. `user_id`는 서버가 정한다. */
	private upsertMemosFromApi = (request: GetMemoResponse[]) =>
		this.requestMemoApi<MemoRow[]>("/memos", {
			method: "PUT",
			body: request.map(({ category, user_id: _userId, ...rest }) => ({
				...removeNullCharacters(rest),
				category: category ? { id: category.id } : undefined,
			})),
		});

	private updateMemoFromApi = ({
		id,
		request,
	}: {
		id: MemoRow["id"];
		request: MemoTable["Update"];
	}) => {
		const { user_id: _userId, ...row } = request;

		return this.requestMemoApi<MemoRow[]>(`/memos/${id}`, {
			method: "PATCH",
			body: removeNullCharacters(row),
		});
	};

	/**
	 * 정렬 값과 id 순서로 메모 페이지를 조회한다. 문자열 커서는 기존 호출에서 사용한다.
	 * @description `API_SERVER.dataApi.memoList`가 켜져 있으면 API 서버(`GET /memos`)에서, 꺼져 있으면 Supabase에서 읽는다.
	 * 두 경로 모두 `{ data, count, error }`로 돌려주고 실패도 던지지 않고 `error`에 담는다.
	 */
	getMemosPaginated = (params: IFGetMemosPaginatedParams) =>
		API_SERVER.dataApi.memoList
			? this.getMemosPaginatedFromApi(params)
			: this.getMemosPaginatedFromSupabase(params);

	private getMemosPaginatedFromApi = async ({
		cursor,
		limit = 20,
		category,
		isWish,
		isStar,
		isReading,
		searchQuery,
		domain,
		sortBy = "updated_at",
		withCount = true,
	}: IFGetMemosPaginatedParams) => {
		try {
			const { data, count } = await requestApi<{
				data: GetMemoResponse[];
				count: number | null;
			}>(this.supabaseClient, "/memos", {
				query: {
					limit,
					category,
					isWish,
					isStar,
					isReading,
					searchQuery,
					domain,
					sortBy,
					withCount,
					...toCursorQuery(cursor),
				},
			});

			return { data, count, error: null };
		} catch (error) {
			return {
				data: null,
				count: null,
				error: error instanceof Error ? error : new Error(String(error)),
			};
		}
	};

	private getMemosPaginatedFromSupabase = ({
		cursor,
		limit = 20,
		category,
		isWish,
		isStar,
		isReading,
		searchQuery,
		domain,
		sortBy = "updated_at",
		withCount = true,
	}: IFGetMemosPaginatedParams) => {
		const selectQuery = category
			? "*, category!inner(id, name, color)"
			: "*, category(id, name, color)";

		const ascending = sortBy === "title";

		let query = this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.select(selectQuery, withCount ? { count: "exact" } : undefined)
			.is("deleted_at", null)
			.order(
				sortBy,
				ascending ? { ascending } : { ascending, nullsFirst: false },
			)
			.order("id", { ascending })
			.limit(limit);

		if (cursor) {
			if (typeof cursor === "string") {
				query = ascending ? query.gt(sortBy, cursor) : query.lt(sortBy, cursor);
			} else if (cursor.value === null) {
				query = query.is(sortBy, null).lt("id", cursor.id);
			} else {
				const operator = ascending ? "gt" : "lt";
				const value = JSON.stringify(cursor.value);
				const cursorFilter = `${sortBy}.${operator}.${value},and(${sortBy}.eq.${value},id.${operator}.${cursor.id})`;
				query = query.or(
					ascending ? cursorFilter : `${cursorFilter},${sortBy}.is.null`,
				);
			}
		}

		if (isWish !== undefined) {
			query = query.eq("isWish", isWish);
		}

		if (isStar !== undefined) {
			query = query.eq("isStar", isStar);
		}

		if (isReading !== undefined) {
			query = query.eq("isReading", isReading);
		}

		if (category) {
			query = query.eq("category.name", category);
		}

		if (searchQuery) {
			query = query.or(getMemoSearchFilter(searchQuery));
		}

		if (domain) {
			query = query.filter("url", "imatch", getDomainUrlPattern(domain));
		}

		return query;
	};

	/**
	 * 삭제되지 않은 메모의 url에서 중복 없는 도메인 목록을 이름순으로 만든다.
	 * @description 최근 수정 순으로 1000건씩 최대 5회(5000건) 읽는다. 그보다 오래된 메모의 도메인은 빠진다.
	 * 첫 배치가 꽉 차면 나머지 4배치는 동시에 읽는다.
	 * 목록 조회와 같은 탭·카테고리 조건으로 좁혀, 목록에서 고른 도메인이 빈 결과가 되지 않게 한다.
	 */
	private getMemoDomainsFromSupabase = async ({
		category,
		isWish,
		isStar,
		isReading,
	}: IFGetMemoDomainsParams = {}) => {
		const fetchBatch = (batchIndex: number) => {
			const from = batchIndex * MEMO_DOMAIN_BATCH_SIZE;
			let query = this.supabaseClient
				.schema(SUPABASE.table.memo)
				.from(SUPABASE.table.memo)
				// 카테고리로 거를 때만 inner join이 필요하다. 반환 타입은 url 하나로 고정한다.
				.select((category ? "url,category!inner(name)" : "url") as "url")
				.is("deleted_at", null)
				.order("updated_at", { ascending: false, nullsFirst: false })
				.order("id", { ascending: false })
				.range(from, from + MEMO_DOMAIN_BATCH_SIZE - 1);

			if (isWish !== undefined) {
				query = query.eq("isWish", isWish);
			}

			if (isStar !== undefined) {
				query = query.eq("isStar", isStar);
			}

			if (isReading !== undefined) {
				query = query.eq("isReading", isReading);
			}

			if (category) {
				query = query.eq("category.name", category);
			}

			return query;
		};

		// 메모가 한 배치보다 적은 사용자가 대부분이라 첫 배치는 혼자 읽는다. 꽉 찼을 때만 나머지를 한꺼번에 읽어
		// 순서대로 최대 5번 왕복하던 것을 2번으로 줄인다.
		const firstBatch = await fetchBatch(0);

		if (firstBatch.error) {
			return { data: null, error: firstBatch.error };
		}

		const batches = [firstBatch.data ?? []];

		if (batches[0].length === MEMO_DOMAIN_BATCH_SIZE) {
			const restBatches = await Promise.all(
				Array.from({ length: MEMO_DOMAIN_MAX_BATCHES - 1 }, (_, index) =>
					fetchBatch(index + 1),
				),
			);
			const failedBatch = restBatches.find((batch) => batch.error);

			if (failedBatch?.error) {
				return { data: null, error: failedBatch.error };
			}

			batches.push(...restBatches.map((batch) => batch.data ?? []));
		}

		const domains = new Set<string>();

		for (const memo of batches.flat()) {
			const domain = getDomainFromUrl(memo.url);

			if (domain) {
				domains.add(domain);
			}
		}

		const sortedDomains = Array.from(domains).sort((first, second) =>
			first.localeCompare(second),
		);

		return { data: sortedDomains, error: null };
	};

	private updateMemoFromSupabase = async ({
		id,
		request,
	}: {
		id: MemoRow["id"];
		request: MemoTable["Update"];
	}) =>
		this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.update(removeNullCharacters(request))
			.eq("id", id)
			.select();

	/**
	 * 메모를 휴지통으로 보낸다.
	 * @description 행을 지우지 않고 `deleted_at`만 찍는다. 하이라이트·카테고리
	 * 관계가 그대로 남아 복구가 UPDATE 한 번으로 끝난다. 영구 삭제는
	 * {@link deleteMemosPermanently}가 따로 맡는다.
	 */
	deleteMemo = async (id: MemoRow["id"]) => this.deleteMemos([id]);

	/** 메모 여러 개를 휴지통으로 보낸다 */
	private deleteMemosFromSupabase = async (idList: MemoRow["id"][]) =>
		this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.update({ deleted_at: new Date().toISOString() })
			.in("id", idList)
			.select();

	/**
	 * 휴지통에 있는 메모를 최근에 버린 순으로 가져온다.
	 * @description 다른 조회는 전부 `deleted_at is null`로 거르므로, 삭제된 행을
	 * 읽는 경로는 여기 하나뿐이다.
	 */
	private getDeletedMemosFromSupabase = async () =>
		this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.select("*, category(id, name, color)")
			.not("deleted_at", "is", null)
			.order("deleted_at", { ascending: false });

	/** 휴지통의 메모를 되살린다 */
	private restoreMemosFromSupabase = async (idList: MemoRow["id"][]) =>
		this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.update({ deleted_at: null })
			.in("id", idList)
			.select();

	/**
	 * 메모를 완전히 지운다. 되돌릴 수 없다.
	 * @description 휴지통 안에서만 부른다. 실수로 살아있는 메모를 지우지 않도록
	 * `deleted_at`이 찍힌 행으로 대상을 한 번 더 좁힌다.
	 */
	private deleteMemosPermanentlyFromSupabase = async (
		idList: MemoRow["id"][],
	) =>
		this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.memo)
			.delete()
			.not("deleted_at", "is", null)
			.in("id", idList)
			.select();
}
