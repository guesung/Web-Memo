import { queryOptions, skipToken, useQuery } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { MemoSupabaseClient } from "../../../types";
import { AdminService } from "../../../utils";
import useSupabaseClientQuery from "./useSupabaseClientQuery";

/**
 * 피드백 한 건 조회의 queryKey·queryFn을 만든다.
 * @description 클라이언트가 없거나 id가 null이면 queryFn을 skipToken으로 두어 조회하지 않는다.
 */
export const feedbackQueryOptions = (
	supabaseClient: MemoSupabaseClient | undefined,
	id: number | null,
) =>
	queryOptions({
		queryFn:
			supabaseClient && id !== null
				? () => new AdminService(supabaseClient).getFeedback(id)
				: skipToken,
		queryKey: QUERY_KEY.feedback(Number(id)),
	});

/**
 * 피드백 한 건 조회.
 * @description `?id=`로 들어온 행이 현재 목록 페이지에 없을 때 그 행만 따로 가져온다.
 */
export default function useFeedbackQuery(id: number | null) {
	const { data: supabaseClient } = useSupabaseClientQuery();

	const query = useQuery(feedbackQueryOptions(supabaseClient, id));

	return { ...query, feedback: query.data ?? null };
}
