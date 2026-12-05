import { CONFIG } from "@web-memo/env";
import { useSubscriptionQuery } from "@web-memo/shared/hooks/billing";
import { useEffect } from "react";
import { clearAiLock, getAiLock, shouldReleaseAiLock } from "../utils/aiLock";

/**
 * 사이드 패널에서 구독·AI 사용량·메모 보유 수를 조회한다.
 * @description 잠금 이후 새로 조회한 결과가 AI 사용 가능을 말하면(결제로 구독 상태가 바뀜) 잠금을 푼다.
 * 조회에 실패해도 기존 잠금과 화면을 그대로 둔다.
 */
export default function useSidePanelSubscription() {
	const query = useSubscriptionQuery(CONFIG.webUrl);
	const { data, dataUpdatedAt } = query;

	useEffect(() => {
		const lock = getAiLock();
		if (
			lock &&
			shouldReleaseAiLock({
				lock,
				now: Date.now(),
				subscription: data,
				subscriptionUpdatedAt: dataUpdatedAt,
			})
		) {
			clearAiLock();
		}
	}, [data, dataUpdatedAt]);

	return query;
}
