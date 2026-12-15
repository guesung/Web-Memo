import type { Language } from "@src/modules/i18n";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { supabaseClientQueryOptions } from "@web-memo/shared/hooks";
import {
	billingQueryKey,
	requestBilling,
} from "@web-memo/shared/hooks/billing";
import { analytics } from "@web-memo/shared/modules/analytics";
import { useState } from "react";

import {
	getSubscribeErrorKind,
	isTossUserCancel,
	loadTossPayments,
	type TSubscribeErrorKind,
} from "../_utils";

const BILLING_POLICY_VERSION = "2026-12";

interface IFBillingSession {
	customerKey: string;
	clientKey: string;
	successUrl: string;
	failUrl: string;
}

/**
 * 결제 세션을 만들고 토스 카드 등록 결제창을 연다.
 * @description 결제창이 열리면 페이지가 토스로 이동하므로 성공 시에는 pending을 풀지 않는다.
 * 금액·사용자는 서버가 정하고 여기서는 보내지 않는다. 사용자가 창을 닫은 것은 오류로 안내하지 않는다.
 */
export default function useSubscribeCheckout(lng: Language) {
	const { data: supabaseClient } = useSuspenseQuery(
		supabaseClientQueryOptions(),
	);
	const queryClient = useQueryClient();
	const [isPending, setIsPending] = useState(false);
	const [errorKind, setErrorKind] = useState<TSubscribeErrorKind | null>(null);

	const start = async () => {
		setIsPending(true);
		setErrorKind(null);

		try {
			const { body: session } = await requestBilling<IFBillingSession>({
				supabaseClient,
				path: "session",
				init: {
					method: "POST",
					body: JSON.stringify({
						priceVersion: BILLING_POLICY_VERSION,
						consentVersion: BILLING_POLICY_VERSION,
						lng,
					}),
				},
			});
			const tossPayments = await loadTossPayments(session.clientKey);
			analytics.trackEvent({
				name: "checkout_started",
				params: { entry: "setting" },
			});
			await tossPayments
				.payment({ customerKey: session.customerKey })
				.requestBillingAuth({
					method: "CARD",
					successUrl: session.successUrl,
					failUrl: session.failUrl,
				});
		} catch (error) {
			setIsPending(false);
			if (isTossUserCancel(error)) return;

			const kind = getSubscribeErrorKind(error);
			setErrorKind(kind);
			// 서버가 이미 구독·진행 중이라고 답하면 카드가 낡은 상태이므로 다시 읽는다
			if (kind === "alreadySubscribed" || kind === "inProgress") {
				void queryClient.invalidateQueries({ queryKey: billingQueryKey.all() });
			}
		}
	};

	const reset = () => {
		setIsPending(false);
		setErrorKind(null);
	};

	return { start, reset, isPending, errorKind };
}
