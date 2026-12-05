import { useCallback, useEffect, useState } from "react";
import { shouldReleaseMemoLimit } from "../utils/memoLimitState";
import useSidePanelSubscription from "./useSidePanelSubscription";

/** 한도로 보류하는 동안 구독·보유 수를 다시 확인하는 간격. 웹에서 구독하거나 휴지통을 비운 것을 알아차린다. */
const RECHECK_INTERVAL_MS = 30_000;

/**
 * 서버가 메모 저장 한도로 새 메모를 거절한 상태와, 그 해제를 관리한다.
 * @description 거절을 알리면 새 메모는 서버로 보내지 않고 로컬 초안에만 둔다. 보류 중에는 주기적으로
 * 구독·보유 수를 새로 조회해, 여유가 생기면(구독 시작·휴지통 비움) 보류를 풀어 초안을 다시 저장하게 한다.
 * 사용처: MemoSection/index.tsx
 */
export default function useMemoLimitGate() {
	const query = useSidePanelSubscription();
	const { data: subscription, dataUpdatedAt, refetch } = query;
	const [limitedAt, setLimitedAt] = useState<number | null>(null);

	const markLimited = useCallback(
		() => setLimitedAt((previous) => previous ?? Date.now()),
		[],
	);

	useEffect(() => {
		if (limitedAt === null) return;
		const timerId = setInterval(() => void refetch(), RECHECK_INTERVAL_MS);
		return () => clearInterval(timerId);
	}, [limitedAt, refetch]);

	useEffect(() => {
		if (
			shouldReleaseMemoLimit({
				limitedAt,
				subscription,
				subscriptionUpdatedAt: dataUpdatedAt,
			})
		) {
			setLimitedAt(null);
		}
	}, [limitedAt, subscription, dataUpdatedAt]);

	return { isMemoLimited: limitedAt !== null, markLimited, subscription };
}
