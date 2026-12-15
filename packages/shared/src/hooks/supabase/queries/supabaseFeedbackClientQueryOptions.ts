import { queryOptions } from "@tanstack/react-query";
import { QUERY_KEY } from "../../../constants";
import type { FeedbackSupabaseClient } from "../../../types";
import { isExtension } from "../../../utils/Environment";
import { getFeedbackSupabaseClient as getSupabaseClientExtension } from "../../../utils/extension";
import { getFeedbackSupabaseClient as getFeedbackSupabaseClientWeb } from "../../../utils/web";

/**
 * 피드백 전용 Supabase 클라이언트 준비의 queryKey·queryFn을 만든다.
 * @description 확장·웹 클라이언트 생성 함수의 반환 타입이 달라 데이터 타입을 FeedbackSupabaseClient로 고정한다.
 */
export const supabaseFeedbackClientQueryOptions = () =>
	queryOptions<FeedbackSupabaseClient, Error>({
		queryFn: isExtension()
			? getSupabaseClientExtension
			: getFeedbackSupabaseClientWeb,
		queryKey: QUERY_KEY.supabaseFeedbackClient(),
	});
