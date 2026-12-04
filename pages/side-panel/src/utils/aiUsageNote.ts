import type { IFSubscriptionSummary } from "@web-memo/shared/hooks/billing";

/** 결과 아래에 한 줄로 알리는 AI 사용량. */
export type TAiUsageNote =
	| { kind: "freeRemaining"; remaining: number }
	| { kind: "paidUsed"; used: number; resetAt: string | null };

/**
 * 구독 상태에서 보여 줄 AI 사용량 한 줄을 고른다.
 * @description 무료 체험은 남은 횟수, 구독은 분모 없이 사용 횟수만 말한다. 조회 실패·미조회는 null이라 한 줄을 생략한다.
 */
export const getAiUsageNote = (
	subscription: IFSubscriptionSummary | undefined,
): TAiUsageNote | null => {
	if (!subscription) return null;
	if (subscription.plan === "paid" && subscription.aiLimit > 0) {
		return {
			kind: "paidUsed",
			used: subscription.aiUsed,
			resetAt: subscription.aiResetAt,
		};
	}
	if (subscription.plan === "free" && subscription.aiFreeLimit > 0) {
		return {
			kind: "freeRemaining",
			remaining: Math.max(
				0,
				subscription.aiFreeLimit - subscription.aiFreeUsed,
			),
		};
	}
	return null;
};
