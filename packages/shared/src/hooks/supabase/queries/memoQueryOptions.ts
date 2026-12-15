import { queryOptions } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import { getPageKey, type IFMemoStore } from "../../../utils";

/** ID 또는 페이지 URL로 메모 후보를 조회하는 memoQueryOptions의 인자 */
interface IFMemoQueryOptionsParams {
	/** 로그인 여부로 고른 메모 저장소(`useMemoStoreQuery`) */
	memoStore: IFMemoStore;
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
	memoStore,
	url,
	id,
}: IFMemoQueryOptionsParams) => {
	const pageKey = url ? getPageKey(url) : undefined;

	return queryOptions({
		queryFn: async () => {
			if (id) {
				const result = await memoStore.getMemoById(id);
				if (result.error) {
					throw result.error;
				}

				return result;
			}
			if (url) {
				const result = await memoStore.getMemoByUrl(url);
				if (result.error) {
					throw result.error;
				}

				return result;
			}
			return { data: [], error: null };
		},
		queryKey: QUERY_KEY.memo({
			url: pageKey,
			id,
			...(memoStore.kind === "local" && { store: "local" as const }),
		}),
		// 기기 저장소는 네트워크가 필요 없다. 기본값이면 오프라인에서 조회가 일시정지돼 저장한 메모가 보이지 않는다.
		networkMode: memoStore.kind === "local" ? "always" : "online",
	});
};
