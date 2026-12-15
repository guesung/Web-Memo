import {
	useMutation,
	useQueryClient,
	useSuspenseQuery,
} from "@tanstack/react-query";
import { supabaseClientQueryOptions } from "@web-memo/shared/hooks";
import {
	billingQueryKey,
	requestBilling,
} from "@web-memo/shared/hooks/billing";

export type TCancelResult = "scheduled" | "processing";

/**
 * 구독 해지(기간말)를 요청한다.
 * @description 202는 결제 승인이 진행 중이라 해지가 아직 반영되지 않은 상태다(processing).
 * 성공이든 실패든 서버 상태가 바뀌었을 수 있어 구독 쿼리를 다시 읽는다.
 */
export default function useCancelSubscription() {
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);
	const queryClient = useQueryClient();

	return useMutation<TCancelResult>({
		mutationFn: async () => {
			const { status } = await requestBilling<unknown>({
				supabaseClient,
				path: "cancel",
				init: { method: "POST" },
			});

			return status === 202 ? "processing" : "scheduled";
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: billingQueryKey.all() }),
	});
}
