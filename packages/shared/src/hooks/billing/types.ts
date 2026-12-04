/** 구독 상태. processing은 결제 확인 중, past_due는 최근 결제 실패다. */
export type TSubscriptionStatus = "free" | "active" | "processing" | "past_due";

/** GET /api/billing/subscription 응답. 비밀 정보는 담지 않는다. */
export interface IFSubscriptionSummary {
	plan: "free" | "paid";
	status: TSubscriptionStatus;
	paidThrough: string | null;
	nextBillingAt: string | null;
	cancelAtPeriodEnd: boolean;
	memoCount: number;
	/** null이면 메모 한도가 적용되지 않는 계정이다. */
	memoLimit: number | null;
	/** 기존 계정 유예가 끝나는 시각. 유예 대상이 아니면 null. */
	memoLimitGraceUntil: string | null;
	aiUsed: number;
	aiLimit: number;
	aiAvailable: boolean;
	aiFreeUsed: number;
	aiFreeLimit: number;
	aiResetAt: string | null;
	cardMasked: string | null;
}

/** GET /api/billing/history 항목. */
export interface IFBillingHistoryItem {
	date: string;
	kind: "charge" | "refund" | "failure";
	amountKrw: number;
	status: "succeeded" | "failed" | "processing" | "refunded";
}

/** 청구·AI API 오류 응답 본문. */
export interface IFBillingErrorBody {
	message?: string;
	code?: string;
	reason?: string;
	resetAt?: string;
	failureCode?: string;
}

/** AI 라우트가 돌려주는 잠금 사유. 클라이언트는 이 값으로 잠금 화면을 고른다. */
export type TAiLockReason =
	| "unauthenticated"
	| "trialExhausted"
	| "paymentRequired"
	| "exhausted"
	| "busy"
	| "unavailable";
