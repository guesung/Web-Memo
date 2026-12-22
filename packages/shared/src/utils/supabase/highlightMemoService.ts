import { API_SERVER } from "../../constants";
import type {
	CreateHighlightMemoResult,
	HighlightMemoLink,
} from "../../types/highlightMemo";
import type { Json } from "../../types/supabase";
import type { MemoSupabaseClient } from "../../types/supabaseCustom";
import { requestApi } from "../apiServer";

/** `/highlight-memos/by-*`가 한 번에 받는 최대 id 수. */
const HIGHLIGHT_MEMO_API_BATCH_SIZE = 500;

/**
 * 직접 연결된 메모와 저장 시점의 인용문만 다룬다. URL 기반 관련 기록과 구분한다.
 * @description `API_SERVER.dataApi.highlight`가 켜져 있으면 API 서버(`/highlight-memos`)로, 꺼져 있으면 Supabase로 처리한다.
 * 두 경로 모두 실패하면 던진다.
 */
export class HighlightMemoService {
	constructor(private readonly client: MemoSupabaseClient) {}

	async create(
		highlightId: number,
		memo: string,
	): Promise<CreateHighlightMemoResult> {
		const data = API_SERVER.dataApi.highlight
			? (
					await requestApi<{ data: Json }>(this.client, "/highlight-memos", {
						method: "POST",
						body: { highlightId, memo },
					})
				).data
			: await this.createFromSupabase(highlightId, memo);
		if (
			!data ||
			typeof data !== "object" ||
			Array.isArray(data) ||
			typeof data.memo_id !== "number" ||
			typeof data.highlight_id !== "number" ||
			typeof data.created !== "boolean" ||
			!(data.deleted_at === null || typeof data.deleted_at === "string")
		)
			throw new Error("Invalid highlight memo response");
		return {
			memo_id: data.memo_id,
			highlight_id: data.highlight_id,
			created: data.created,
			deleted_at: data.deleted_at,
		};
	}

	private async createFromSupabase(highlightId: number, memo: string) {
		const { data, error } = await this.client
			.schema("memo")
			.rpc("create_memo_from_highlight", {
				p_highlight_id: highlightId,
				p_memo: memo,
			});
		if (error) throw error;

		return data;
	}

	getByHighlightIds(ids: number[]) {
		return this.getLinks("highlight_id", ids);
	}

	getByMemoIds(ids: number[]) {
		return this.getLinks("memo_id", ids);
	}

	private async getLinks(
		column: "highlight_id" | "memo_id",
		ids: number[],
	): Promise<HighlightMemoLink[]> {
		const uniqueIds = Array.from(new Set(ids));
		if (API_SERVER.dataApi.highlight) {
			return this.getLinksFromApi(
				column === "highlight_id" ? "by-highlights" : "by-memos",
				uniqueIds,
			);
		}

		const links: HighlightMemoLink[] = [];
		for (let start = 0; start < uniqueIds.length; start += 100) {
			const { data, error } = await this.client
				.schema("memo")
				.from("highlight_memo_source")
				.select("*, memo:memo_id(id,memo,deleted_at)")
				.in(column, uniqueIds.slice(start, start + 100));
			if (error) throw error;
			links.push(...(data ?? []));
		}
		return links;
	}

	private async getLinksFromApi(
		target: "by-highlights" | "by-memos",
		ids: number[],
	): Promise<HighlightMemoLink[]> {
		const links: HighlightMemoLink[] = [];
		for (
			let start = 0;
			start < ids.length;
			start += HIGHLIGHT_MEMO_API_BATCH_SIZE
		) {
			const { data } = await requestApi<{ data: HighlightMemoLink[] }>(
				this.client,
				`/highlight-memos/${target}`,
				{
					method: "POST",
					body: {
						ids: ids.slice(start, start + HIGHLIGHT_MEMO_API_BATCH_SIZE),
					},
				},
			);
			links.push(...data);
		}
		return links;
	}
}
