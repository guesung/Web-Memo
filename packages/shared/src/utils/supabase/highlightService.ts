import { API_SERVER, SUPABASE } from "../../constants";
import type { HighlightTable, MemoSupabaseClient } from "../../types";
import { requestApiResult, type TApiResult } from "../apiServer";
import type { IFHighlightStore } from "../highlightStore/highlightStore";
import { getLegacyUrlPrefixPattern, getPageKey } from "../Url";
import { fetchAllByPageKeyBatched } from "./fetchAllByPageKeyBatched";

/** 하이라이트 목록 페이지네이션 커서. (정렬값, id) 복합 커서로 중복·누락을 막는다. */
export interface HighlightPageCursor {
	value: string;
	id: number;
}

/** URL별 하이라이트 개수. `get_highlight_counts` RPC의 반환 행 */
export interface HighlightCountRow {
	url: string;
	count: number;
}

/** 페이지 식별값별 하이라이트 개수. */
export interface IFHighlightCountByPageKeyRow {
	page_key: string;
	count: number;
}

/** `/highlights`의 주소·페이지 키 목록 요청이 한 번에 받는 최대 개수. 넘으면 나눠 보낸다. */
const HIGHLIGHT_API_BATCH_SIZE = 500;

/**
 * 하이라이트 저장과 조회를 담당한다.
 * @description `API_SERVER.dataApi.highlight`가 켜져 있으면 API 서버(`/highlights`)로, 꺼져 있으면 Supabase로 처리한다.
 * 두 경로 모두 supabase-js와 같은 `{ data, error }`를 돌려준다. `user_id`·`page_key`는 서버가 정하므로 API로는 보내지 않는다.
 */
export class HighlightService implements IFHighlightStore {
	readonly kind = "remote" as const;
	supabaseClient: MemoSupabaseClient;

	constructor(supabaseClient: MemoSupabaseClient) {
		this.supabaseClient = supabaseClient;
	}

	private get table() {
		return this.supabaseClient
			.schema(SUPABASE.schema.memo)
			.from(SUPABASE.table.highlight);
	}

	/**
	 * 모바일 WebView 복원용. 페이지 하나의 하이라이트를 모두 가져온다.
	 * @description 키가 비어 있는 옛 행은 원본 URL 접두로 서버에서 먼저 좁힌다.
	 */
	getHighlightsByUrl = async (url: string) =>
		API_SERVER.dataApi.highlight
			? requestApiResult<HighlightTable["Row"][]>(
					this.supabaseClient,
					"/highlights/by-url",
					{ query: { url } },
				)
			: this.getHighlightsByUrlFromSupabase(url);

	private getHighlightsByUrlFromSupabase = async (url: string) => {
		const pageKey = getPageKey(url);
		return fetchAllByPageKeyBatched<HighlightTable["Row"]>({
			fetchBatch: (lastId, batchSize) =>
				this.table
					.select("*")
					.in("page_key", [pageKey, ""])
					.like("url", getLegacyUrlPrefixPattern(pageKey))
					.gt("id", lastId)
					.order("id", { ascending: true })
					.limit(batchSize),
			matches: (highlight) => {
				try {
					return (highlight.page_key || getPageKey(highlight.url)) === pageKey;
				} catch {
					return false;
				}
			},
		});
	};

	/** 소유자의 하이라이트 한 건과 저장된 원본 URL을 확인한다. */
	getHighlightById = async ({ id, userId }: { id: number; userId: string }) =>
		API_SERVER.dataApi.highlight
			? requestApiResult<HighlightTable["Row"] | null>(
					this.supabaseClient,
					`/highlights/${id}`,
				)
			: this.table.select("*").eq("id", id).eq("user_id", userId).maybeSingle();

	/** 메모 목록의 페이지 키와 연결된 하이라이트를 일괄 조회한다. RLS로 소유권을 제한한다. */
	getHighlightsByUrls = async (urls: string[]) => {
		const uniqueUrls = Array.from(
			new Set(urls.filter(Boolean).map(getPageKey)),
		);
		if (uniqueUrls.length === 0) {
			return { data: [] as HighlightTable["Row"][], error: null };
		}

		return API_SERVER.dataApi.highlight
			? this.requestInBatches<HighlightTable["Row"]>(
					"/highlights/by-urls",
					"urls",
					uniqueUrls,
				)
			: this.getHighlightsByUrlsFromSupabase(uniqueUrls);
	};

	private getHighlightsByUrlsFromSupabase = async (uniqueUrls: string[]) => {
		const highlights: HighlightTable["Row"][] = [];
		for (const urlBatch of getPageKeyBatches(uniqueUrls)) {
			const { data, error } = await fetchAllByPageKeyBatched<
				HighlightTable["Row"]
			>({
				fetchBatch: (lastId, batchSize) =>
					this.table
						.select("*")
						.in("page_key", [...urlBatch, ""])
						.gt("id", lastId)
						.order("id", { ascending: true })
						.limit(batchSize),
				matches: (highlight) => {
					try {
						return urlBatch.includes(
							highlight.page_key || getPageKey(highlight.url),
						);
					} catch {
						return false;
					}
				},
			});
			if (error) {
				return { data: null, error };
			}
			highlights.push(...(data ?? []));
		}

		return { data: highlights, error: null };
	};

	getHighlightsPaginated = async (params: {
		cursor?: HighlightPageCursor;
		limit?: number;
		searchQuery?: string;
		color?: string;
	}) =>
		API_SERVER.dataApi.highlight
			? requestApiResult<HighlightTable["Row"][]>(
					this.supabaseClient,
					"/highlights",
					{
						query: {
							limit: params.limit ?? 20,
							searchQuery: params.searchQuery,
							color: params.color,
							cursorValue: params.cursor?.value,
							cursorId: params.cursor?.id,
						},
					},
				)
			: this.getHighlightsPaginatedFromSupabase(params);

	private getHighlightsPaginatedFromSupabase = async ({
		cursor,
		limit = 20,
		searchQuery,
		color,
	}: {
		cursor?: HighlightPageCursor;
		limit?: number;
		searchQuery?: string;
		color?: string;
	}) => {
		let query = this.table.select("*");

		if (color) {
			query = query.eq("color", color);
		}

		if (searchQuery) {
			query = query.or(
				`exact_text.ilike.%${searchQuery}%,note.ilike.%${searchQuery}%`,
			);
		}

		if (cursor) {
			query = query.or(
				`created_at.lt.${cursor.value},and(created_at.eq.${cursor.value},id.lt.${cursor.id})`,
			);
		}

		return query
			.order("created_at", { ascending: false })
			.order("id", { ascending: false })
			.limit(limit);
	};

	insertHighlight = async (request: HighlightTable["Insert"]) => {
		if (!API_SERVER.dataApi.highlight) {
			return this.table
				.insert({ ...request, page_key: getPageKey(request.url) })
				.select();
		}

		const { user_id: _userId, page_key: _pageKey, ...row } = request;

		return requestApiResult<HighlightTable["Row"][]>(
			this.supabaseClient,
			"/highlights",
			{ method: "POST", body: row },
		);
	};

	updateHighlight = async ({
		id,
		request,
		scope,
	}: {
		scope?: { url: string; userId: string };
		id: number;
		request: HighlightTable["Update"];
	}) =>
		API_SERVER.dataApi.highlight
			? requestApiResult<HighlightTable["Row"][]>(
					this.supabaseClient,
					`/highlights/${id}`,
					{
						method: "PATCH",
						body: {
							color: request.color,
							note: request.note,
							scopeUrl: scope?.url,
						},
					},
				)
			: this.updateHighlightFromSupabase({ id, request, scope });

	private updateHighlightFromSupabase = async ({
		id,
		request,
		scope,
	}: {
		scope?: { url: string; userId: string };
		id: number;
		request: HighlightTable["Update"];
	}) => {
		let query = this.table
			.update({ ...request, updated_at: new Date().toISOString() })
			.eq("id", id);
		if (scope) {
			query = query.eq("url", scope.url).eq("user_id", scope.userId);
		}

		return query.select();
	};

	/** 삭제된 행을 반환해 RLS 또는 범위 불일치로 삭제되지 않은 요청을 구분한다. */
	deleteHighlight = async (
		id: number,
		scope?: { url: string; userId: string },
	) =>
		API_SERVER.dataApi.highlight
			? requestApiResult<HighlightTable["Row"][]>(
					this.supabaseClient,
					`/highlights/${id}`,
					{ method: "DELETE", query: { scopeUrl: scope?.url } },
				)
			: this.deleteHighlightFromSupabase(id, scope);

	private deleteHighlightFromSupabase = async (
		id: number,
		scope?: { url: string; userId: string },
	) => {
		let query = this.table.delete().eq("id", id);
		if (scope) {
			query = query.eq("url", scope.url).eq("user_id", scope.userId);
		}

		return query.select();
	};

	/**
	 * URL별 하이라이트 개수를 조회한다.
	 * @description RLS가 적용되므로 호출자 본인의 하이라이트만 집계된다.
	 * 개수가 0인 URL은 결과에 포함되지 않으므로, 호출 측이 없으면 0으로 취급해야 한다.
	 */
	getHighlightCounts = async (urls: string[]) =>
		API_SERVER.dataApi.highlight
			? this.requestInBatches<HighlightCountRow>(
					"/highlights/counts",
					"urls",
					urls,
				)
			: this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_highlight_counts", { target_urls: urls });

	/** 키가 채워진 행과 기존 빈 키 행을 같은 조회에서 집계한다. */
	getHighlightCountsByPageKeys = async (pageKeys: string[]) => {
		if (pageKeys.length === 0) {
			return { data: [] as IFHighlightCountByPageKeyRow[], error: null };
		}

		return API_SERVER.dataApi.highlight
			? this.requestInBatches<IFHighlightCountByPageKeyRow>(
					"/highlights/counts-by-page-keys",
					"pageKeys",
					Array.from(new Set(pageKeys)),
				)
			: this.getHighlightCountsByPageKeysFromSupabase(pageKeys);
	};

	private getHighlightCountsByPageKeysFromSupabase = async (
		pageKeys: string[],
	) => {
		const targetPageKeys = new Set(pageKeys);
		const counts = new Map<string, number>();
		for (const pageKeyBatch of getPageKeyBatches(Array.from(targetPageKeys))) {
			const { data, error } = await fetchAllByPageKeyBatched<
				Pick<HighlightTable["Row"], "id" | "url" | "page_key">
			>({
				fetchBatch: (lastId, batchSize) =>
					this.table
						.select("id, url, page_key")
						.in("page_key", [...pageKeyBatch, ""])
						.gt("id", lastId)
						.order("id", { ascending: true })
						.limit(batchSize),
				matches: (highlight) => {
					try {
						return pageKeyBatch.includes(
							highlight.page_key || getPageKey(highlight.url),
						);
					} catch {
						// 백필할 수 없는 기존 URL은 다른 페이지의 집계를 막지 않는다.
						return false;
					}
				},
			});
			if (error) {
				return { data: null, error };
			}
			for (const highlight of data ?? []) {
				const pageKey = highlight.page_key || getPageKey(highlight.url);
				counts.set(pageKey, (counts.get(pageKey) ?? 0) + 1);
			}
		}
		return {
			data: Array.from(counts).map(([page_key, count]) => ({
				page_key,
				count,
			})),
			error: null,
		};
	};
	/** 목록 본문(`POST`)을 500개씩 나눠 보내 결과를 이어 붙인다. 한 묶음이 실패하면 거기서 멈춘다. */
	private requestInBatches = async <TRow>(
		path: string,
		field: "urls" | "pageKeys",
		values: string[],
	): Promise<TApiResult<TRow[]>> => {
		const rows: TRow[] = [];
		for (
			let start = 0;
			start < values.length;
			start += HIGHLIGHT_API_BATCH_SIZE
		) {
			const { data, error } = await requestApiResult<TRow[]>(
				this.supabaseClient,
				path,
				{
					method: "POST",
					body: {
						[field]: values.slice(start, start + HIGHLIGHT_API_BATCH_SIZE),
					},
				},
			);
			if (error) {
				return { data: null, error };
			}
			rows.push(...data);
		}

		return { data: rows, error: null };
	};
}

const getPageKeyBatches = (pageKeys: string[]): string[][] => {
	const batches: string[][] = [];
	let batch: string[] = [];
	let encodedLength = 0;
	for (const pageKey of pageKeys) {
		const nextLength = encodeURIComponent(pageKey).length + 6;
		if (
			batch.length > 0 &&
			(batch.length >= 20 || encodedLength + nextLength > 6000)
		) {
			batches.push(batch);
			batch = [];
			encodedLength = 0;
		}
		batch.push(pageKey);
		encodedLength += nextLength;
	}
	if (batch.length > 0) {
		batches.push(batch);
	}

	return batches;
};
