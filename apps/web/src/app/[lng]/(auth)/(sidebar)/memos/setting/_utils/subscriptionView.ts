import type { Language } from "@src/modules/i18n";
import type { IFSubscriptionSummary } from "@web-memo/shared/hooks/billing";

export type TSubscriptionKind =
	| "free"
	| "active"
	| "cancelScheduled"
	| "pastDue"
	| "processing";

type TBadgeVariant = "default" | "secondary" | "outline" | "destructive";

/** 구독 카드가 어느 상태 화면을 그릴지 서버 응답에서 고른다. */
export const getSubscriptionKind = ({
	status,
	cancelAtPeriodEnd,
}: Pick<
	IFSubscriptionSummary,
	"status" | "cancelAtPeriodEnd"
>): TSubscriptionKind => {
	if (status === "processing") return "processing";
	if (status === "past_due") return "pastDue";
	if (status === "active")
		return cancelAtPeriodEnd ? "cancelScheduled" : "active";
	return "free";
};

export const SUBSCRIPTION_BADGE_VARIANT: Record<
	TSubscriptionKind,
	TBadgeVariant
> = {
	free: "secondary",
	active: "default",
	cancelScheduled: "outline",
	pastDue: "destructive",
	processing: "outline",
};

/** 청구일은 KST 달력 기준이라 보는 사람의 시간대와 무관하게 KST로 "M월 D일"을 만든다. */
export const formatMonthDay = (
	iso: string | null,
	lng: Language,
): string | null => {
	if (!iso) return null;
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return null;

	return new Intl.DateTimeFormat(lng, {
		month: "long",
		day: "numeric",
		timeZone: "Asia/Seoul",
	}).format(date);
};

/** 보유 수 막대의 채움 비율(0~100). 한도가 없으면 막대를 그리지 않으므로 null. */
export const getMemoUsagePercent = (
	memoCount: number,
	memoLimit: number | null,
): number | null => {
	if (memoLimit === null || memoLimit <= 0) return null;

	return Math.min(100, Math.round((memoCount / memoLimit) * 100));
};
