import { queryOptions } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { getPageKey, MemoService } from "../../../utils";

/** ID 또는 페이지 URL로 메모 후보를 조회하는 memoQueryOptions의 인자 */
interface IFMemoQueryOptionsParams {
	supabaseClient: MemoSupabaseClient;
	url?: string;
	id?: number;
}

/**
 * 메모 후보 조회의 queryKey·queryFn을 만든다.
 *
 * @description prefetch와 useQuery가 같은 키·조회 함수를 써서 같은 캐시를 보게 한다.
 * 응답의 error는 throw해 실패로 다룬다.
 */
export const memoQueryOptions = ({
	supabaseClient,
	url,
	id,
}: IFMemoQueryOptionsParams) => {
	const memoService = new MemoService(supabaseClient);
	const pageKey = url ? getPageKey(url) : undefined;

	return queryOptions({
		queryFn: async () => {
			if (id) {
				const result = await memoService.getMemoById(id);
				if (result.error) {
					throw result.error;
				}

				return result;
			}
			if (url) {
				const result = await memoService.getMemoByUrl(url);
				if (result.error) {
					throw result.error;
				}

				return result;
			}
			return { data: [], error: null };
		},
		queryKey: QUERY_KEY.memo({ url: pageKey, id }),
	});
};
