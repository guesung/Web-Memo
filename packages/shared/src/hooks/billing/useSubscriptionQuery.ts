import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { supabaseClientQueryOptions } from "../supabase/queries/supabaseClientQueryOptions";
import useSupabaseUserQuery from "../supabase/queries/useSupabaseUserQuery";
import { requestBilling } from "./requestBilling";
import type { IFBillingHistoryItem, IFSubscriptionSummary } from "./types";

/** 구독 관련 쿼리 키. 결제·해지 후 `billingQueryKey.all()`로 한꺼번에 무효화한다. */
export const billingQueryKey = {
	all: () => ["billing"] as const,
	subscription: (userId?: string) =>
		["billing", "subscription", userId] as const,
	history: (userId?: string) => ["billing", "history", userId] as const,
};

/**
 * 서버가 확인한 구독·메모 보유 수·AI 사용량을 조회한다.
 * @description 조회 실패를 무료 상태로 바꾸지 않는다. 호출한 쪽은 isError를 따로 그린다.
 * @param baseUrl 확장에서 부를 때 웹 주소. 웹에서는 비운다.
 */
export const useSubscriptionQuery = (baseUrl = "") => {
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);
	const { data: userResponse } = useSupabaseUserQuery();
	const userId = userResponse.data.user?.id;

	return useQuery({
		queryKey: billingQueryKey.subscription(userId),
		enabled: !!userId,
		staleTime: 30_000,
		queryFn: async () =>
			(
				await requestBilling<IFSubscriptionSummary>({
					supabaseClient,
					baseUrl,
					path: "subscription",
				})
			).body,
	});
};

/** 최근 결제 내역(최대 24건)을 조회한다. 열 때만 부르도록 enabled를 넘긴다. */
export const useBillingHistoryQuery = (enabled: boolean, baseUrl = "") => {
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);
	const { data: userResponse } = useSupabaseUserQuery();
	const userId = userResponse.data.user?.id;

	return useQuery({
		queryKey: billingQueryKey.history(userId),
		enabled: enabled && !!userId,
		queryFn: async () =>
			(
				await requestBilling<IFBillingHistoryItem[]>({
					supabaseClient,
					baseUrl,
					path: "history",
				})
			).body,
	});
};
