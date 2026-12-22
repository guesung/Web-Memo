import { createClient } from "@supabase/supabase-js";
import { API_SERVER, SUPABASE } from "@web-memo/shared/constants";
import { requestApiWithToken } from "@web-memo/shared/utils/api-server";
import { unstable_cache } from "next/cache";

const DEFAULT_MEMO_COUNT = 10000;

const fetchMemoCountFromApi = async (): Promise<number> => {
	const { data } = await requestApiWithToken<{ data: number | null }>(
		null,
		"/public/memo-count",
	);

	return data ?? DEFAULT_MEMO_COUNT;
};

const fetchMemoCount = async (): Promise<number> => {
	try {
		if (API_SERVER.dataApi.memo) {
			return await fetchMemoCountFromApi();
		}

		const supabase = createClient(SUPABASE.url, SUPABASE.anonKey, {
			db: { schema: SUPABASE.table.memo },
		});
		const { data, error } = await supabase.rpc(
			"get_memo_count" as unknown as never,
		);

		if (error) {
			console.error("Failed to fetch memo count:", error);
			return DEFAULT_MEMO_COUNT;
		}

		return (data as number) ?? DEFAULT_MEMO_COUNT;
	} catch (error) {
		console.error("Failed to fetch memo count:", error);
		return DEFAULT_MEMO_COUNT;
	}
};

export const getMemoCount = unstable_cache(fetchMemoCount, ["memo-count"], {
	revalidate: 3600,
});
