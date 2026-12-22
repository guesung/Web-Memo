import { API_SERVER, SUPABASE } from "../../constants";
import type {
	CategoryRow,
	CategoryTable,
	MemoSupabaseClient,
} from "../../types";
import { requestApiResult } from "../apiServer";

/**
 * 메모 카테고리의 조회와 변경을 처리한다.
 * @description `API_SERVER.dataApi.category`가 켜져 있으면 API 서버(`/categories`)로, 꺼져 있으면 Supabase로 처리한다.
 * 두 경로 모두 supabase-js와 같은 `{ data, error }`를 돌려준다. `user_id`는 서버가 정하므로 API로는 보내지 않는다.
 */
export class CategoryService {
	supabaseClient: MemoSupabaseClient;

	constructor(supabaseClient: MemoSupabaseClient) {
		this.supabaseClient = supabaseClient;
	}

	private get table() {
		return this.supabaseClient
			.schema(SUPABASE.table.memo)
			.from(SUPABASE.table.category);
	}

	insertCategory = async (request: CategoryTable["Insert"]) =>
		API_SERVER.dataApi.category
			? requestApiResult<CategoryRow[]>(this.supabaseClient, "/categories", {
					method: "POST",
					body: { name: request.name, color: request.color },
				})
			: this.table.insert(request).select();

	upsertCategories = async (request: CategoryTable["Insert"][]) =>
		API_SERVER.dataApi.category
			? requestApiResult<CategoryRow[]>(this.supabaseClient, "/categories", {
					method: "PUT",
					body: request.map(({ id, name, color }) => ({ id, name, color })),
				})
			: this.table.upsert(request).select();

	getCategories = async () =>
		API_SERVER.dataApi.category
			? requestApiResult<CategoryRow[]>(this.supabaseClient, "/categories")
			: this.table.select("*").order("created_at", { ascending: false });

	updateCategory = async ({
		id,
		request,
	}: {
		id: CategoryRow["id"];
		request: CategoryTable["Update"];
	}) =>
		API_SERVER.dataApi.category
			? requestApiResult<CategoryRow[]>(
					this.supabaseClient,
					`/categories/${id}`,
					{
						method: "PATCH",
						body: { name: request.name, color: request.color },
					},
				)
			: this.table.update(request).eq("id", id).select();

	deleteCategory = async (id: CategoryRow["id"]) =>
		API_SERVER.dataApi.category
			? requestApiResult<CategoryRow[]>(
					this.supabaseClient,
					`/categories/${id}`,
					{ method: "DELETE" },
				)
			: this.table.delete().eq("id", id).select();
}
