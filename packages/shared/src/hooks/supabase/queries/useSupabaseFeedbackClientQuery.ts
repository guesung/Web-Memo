import { queryOptions, useQuery } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { FeedbackSupabaseClient } from "../../../types";
import { isExtension } from "../../../utils/Environment";
import { getFeedbackSupabaseClient as getSupabaseClientExtension } from "../../../utils/extension";
import { getFeedbackSupabaseClient as getFeedbackSupabaseClientWeb } from "../../../utils/web";

/** 피드백 전용 Supabase 클라이언트 준비의 queryKey·queryFn을 만든다. */
export const supabaseFeedbackClientQueryOptions = () =>
	queryOptions({
		queryFn: isExtension()
			? getSupabaseClientExtension
			: getFeedbackSupabaseClientWeb,
		queryKey: QUERY_KEY.supabaseFeedbackClient(),
	});

export default function useSupabaseFeedbackClientQuery() {
	const query = useQuery(supabaseFeedbackClientQueryOptions());

	return {
		...query,
		data: query.data as FeedbackSupabaseClient,
	};
}
