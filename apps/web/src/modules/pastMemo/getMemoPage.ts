import { createClient } from "@supabase/supabase-js";
import { API_SERVER, SUPABASE } from "@web-memo/shared/constants";
import type { Database } from "@web-memo/shared/types";
import { requestApiWithToken } from "@web-memo/shared/utils/api-server";

/**
 * 과거 메모 판정의 후보가 되는 메모 한 건.
 * @description 메모 본문(memo·impression·actionItem)은 읽지 않는다. 제목·URL만으로 판정한다.
 */
export interface IFMemoCandidate {
	id: number;
	title: string;
	url: string;
	favIconUrl: string | null;
	updated_at: string | null;
}

/**
 * 사용자의 비삭제 메모를 최근 수정 순으로 한 페이지씩 읽는다.
 * @description 서비스 롤 키를 쓰지 않고 사용자 토큰을 실은 클라이언트로 조회해 RLS를 그대로 탄다.
 * urlPattern을 주면 원본 URL이 그 ILIKE 패턴에 맞는 메모만 읽는다. 조회에 실패하면 오류를 그대로 던진다.
 * `API_SERVER.dataApi.memo`가 켜져 있으면 API 서버(`GET /memos/candidates`)에서 읽는다. 사용자는 토큰으로 정해지므로 `userId`는 쓰지 않는다.
 */
export const getMemoPage = (params: IFGetMemoPageParams) =>
	API_SERVER.dataApi.memo
		? getMemoPageFromApi(params)
		: getMemoPageFromSupabase(params);

interface IFGetMemoPageParams {
	accessToken: string;
	userId: string;
	offset: number;
	pageSize: number;
	urlPattern?: string;
}

const getMemoPageFromApi = async ({
	accessToken,
	offset,
	pageSize,
	urlPattern,
}: IFGetMemoPageParams): Promise<IFMemoCandidate[]> => {
	const { data } = await requestApiWithToken<{ data: IFMemoCandidate[] }>(
		accessToken,
		"/memos/candidates",
		{ query: { offset, limit: pageSize, urlPattern } },
	);

	return data;
};

const getMemoPageFromSupabase = async ({
	accessToken,
	userId,
	offset,
	pageSize,
	urlPattern,
}: IFGetMemoPageParams): Promise<IFMemoCandidate[]> => {
	const supabaseClient = createClient<Database, "memo">(
		SUPABASE.url,
		SUPABASE.anonKey,
		{
			global: { headers: { Authorization: `Bearer ${accessToken}` } },
			db: { schema: SUPABASE.schema.memo },
			auth: { persistSession: false, autoRefreshToken: false },
		},
	);

	const baseQuery = supabaseClient
		.from(SUPABASE.table.memo)
		.select("id,title,url,favIconUrl,updated_at")
		.eq("user_id", userId)
		.is("deleted_at", null);
	const filteredQuery = urlPattern
		? baseQuery.ilike("url", urlPattern)
		: baseQuery;
	const { data, error } = await filteredQuery
		// Postgres의 DESC는 NULL을 앞에 두므로, 수정 시각이 없는 메모가 최근 메모를 밀어내지 않게 뒤로 보낸다.
		.order("updated_at", { ascending: false, nullsFirst: false })
		.order("id", { ascending: false })
		.range(offset, offset + pageSize - 1);

	if (error) {
		throw error;
	}

	return data;
};
