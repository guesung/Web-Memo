import { queryOptions, skipToken, useQuery } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { AdminService, type IFGetFeedbacksParams } from "../../../utils";
import useSupabaseClientQuery from "./useSupabaseClientQuery";

/**
 * 관리자 피드백 목록 조회의 queryKey·queryFn을 만든다.
 * @description 클라이언트가 없으면 queryFn을 skipToken으로 두어 조회하지 않는다.
 */
export const feedbacksQueryOptions = (
	supabaseClient: MemoSupabaseClient | undefined,
	params: IFGetFeedbacksParams = {},
) =>
	queryOptions({
		queryFn: supabaseClient
			? () => new AdminService(supabaseClient).getFeedbacks(params)
			: skipToken,
		queryKey: QUERY_KEY.feedbacks(
			params.searchQuery,
			params.page,
			params.pageSize,
		),
	});

/**
 * 관리자 피드백 목록 조회.
 * @description 피드백은 관리자 RPC로만 읽히므로 로그인 세션이 붙은 클라이언트를 쓴다.
 * 익명 피드백 클라이언트로는 `auth.uid()`가 비어 권한 검사에서 막힌다.
 */
export default function useFeedbacksQuery(params: IFGetFeedbacksParams = {}) {
	const { data: supabaseClient } = useSupabaseClientQuery();

	const query = useQuery(feedbacksQueryOptions(supabaseClient, params));

	return {
		...query,
		feedbacks: query.data?.data ?? [],
		totalCount: query.data?.count ?? 0,
	};
}
