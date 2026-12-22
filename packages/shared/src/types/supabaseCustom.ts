import type {
	PostgrestSingleResponse,
	QueryData,
	SupabaseClient,
} from "@supabase/supabase-js";
import type { IFMemoStoreResponse } from "../utils/memoStore/memoStore";
import type { MemoService } from "../utils/Supabase";

import type { Database } from "./supabase";

// memo schema

export type MemoSupabaseClient = SupabaseClient<Database, "memo">;

export type MemoTable = Database["memo"]["Tables"]["memo"];
export type MemoRow = MemoTable["Row"];
/** 메모 쓰기 결과. Supabase 경로와 API 경로가 같은 `{ data, error }` 모양으로 돌려준다. */
export type MemoSupabaseResponse = IFMemoStoreResponse<Array<MemoTable["Row"]>>;

export type CategoryTable = Database["memo"]["Tables"]["category"];
export type CategoryRow = CategoryTable["Row"];
export type CategorySupabaseResponse = PostgrestSingleResponse<
	Array<CategoryTable["Row"]>
>;

export type SettingTable = Database["memo"]["Tables"]["setting"];
export type SettingRow = SettingTable["Row"];

export type FavoriteTable = Database["memo"]["Tables"]["favorite"];
export type HighlightTable = Database["memo"]["Tables"]["highlight"];
export type HighlightRow = HighlightTable["Row"];

export type NoticeTable = Database["memo"]["Tables"]["notice"];
export type NoticeRow = NoticeTable["Row"];

export type GetMemoResponse = QueryData<
	ReturnType<MemoService["getMemosFromSupabase"]>
>[number];

export type FeedbackSupabaseClient = SupabaseClient<Database, "feedback">;

// feedback schema

export type FeedbackTable = Database["feedback"]["Tables"]["feedbacks"];
export type FeedbackRow = FeedbackTable["Row"];
export type FeedbackInsert = FeedbackTable["Insert"];
export type FeedbackUpdate = FeedbackTable["Update"];

export interface FeedbackSupabaseResponse {
	data: FeedbackRow[] | null;
	error: Error | null;
}
