import type { IFSubscriptionSummary } from "@web-memo/shared/hooks/billing";
import { MEMO_LIMIT_WARNING_COUNT } from "@web-memo/shared/utils/memo-limit";

type TMemoCountSummary = Pick<IFSubscriptionSummary, "memoCount" | "memoLimit">;

/**
 * 한도까지 몇 개 더 저장할 수 있는지 알려 줄 때만 그 개수를 돌려준다.
 * @description 보유 수가 {@link MEMO_LIMIT_WARNING_COUNT} 이상이고 아직 한도 전일 때만이다.
 * 한도가 없는 계정(memoLimit null)이나 조회 실패(undefined)면 안내하지 않는다.
 */
export const getRemainingMemoCount = (
	summary: TMemoCountSummary | undefined,
): number | null => {
	if (!summary || summary.memoLimit === null) return null;
	if (summary.memoCount < MEMO_LIMIT_WARNING_COUNT) return null;

	const remaining = summary.memoLimit - summary.memoCount;
	return remaining > 0 ? remaining : null;
};

/** 새 메모를 저장할 여유가 있다고 서버가 말했는지. 조회하지 못했으면 여유를 단정하지 않는다. */
export const hasMemoLimitRoom = (
	summary: TMemoCountSummary | undefined,
): boolean =>
	summary !== undefined &&
	(summary.memoLimit === null || summary.memoCount < summary.memoLimit);

/**
 * 한도 거절로 보류해 둔 초안을 다시 저장해도 되는지 판단한다.
 * @description 거절한 뒤에 새로 조회한 구독 상태가 여유를 말할 때만 푼다. 거절 전에 받아 둔
 * 조회 결과로 풀면 같은 거절을 되풀이한다.
 */
export const shouldReleaseMemoLimit = ({
	limitedAt,
	subscription,
	subscriptionUpdatedAt,
}: {
	limitedAt: number | null;
	subscription: TMemoCountSummary | undefined;
	subscriptionUpdatedAt: number;
}): boolean =>
	limitedAt !== null &&
	subscriptionUpdatedAt > limitedAt &&
	hasMemoLimitRoom(subscription);
