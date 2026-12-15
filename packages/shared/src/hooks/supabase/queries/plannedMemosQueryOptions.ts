import { queryOptions } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { GetMemoResponse, MemoSupabaseClient } from "../../../types";
import { MemoService } from "../../../utils";

/** 읽을 계획 탭의 필터 조건. */
interface IFPlannedMemosQueryParams {
	category?: string;
	searchQuery?: string;
}

/**
 * 계획 날짜가 있는 메모 조회의 queryKey·queryFn·select를 만든다. Suspense로 읽으므로 클라이언트가 필수다.
 * @description 무한 스크롤을 쓰지 않는다. 커서가 정렬 컬럼 값이라 같은 날짜에 여러 건이면 페이지가 어긋나고,
 * 계획해 둔 글은 수십 건 규모라 상한 안에서 한 번에 받아 화면이 구역을 나눈다.
 */
export const plannedMemosQueryOptions = (
	supabaseClient: MemoSupabaseClient,
	{ category, searchQuery }: IFPlannedMemosQueryParams = {},
) =>
	queryOptions({
		queryKey: QUERY_KEY.memosPlanned(category, searchQuery),
		queryFn: async () => {
			const result = await new MemoService(supabaseClient).getPlannedMemos({
				category,
				searchQuery,
			});

			return {
				data: (result.data ?? []) as GetMemoResponse[],
				/** 화면은 실패를 빈 목록으로 보이지만, QueryCache가 이 값을 보고 Sentry에 보고한다. */
				error: result.error,
			};
		},
		select: (response) => ({ memos: response.data, error: response.error }),
	});
