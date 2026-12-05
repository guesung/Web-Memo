import { NextResponse } from "next/server";

/** 결제 API 공통 오류 코드입니다. 메시지는 사람이 읽는 문장이고, 분기는 code로 합니다. */
export type TBillingErrorCode =
	| "UNAUTHENTICATED"
	| "BAD_REQUEST"
	| "BILLING_DISABLED"
	| "PRICE_VERSION_MISMATCH"
	| "SESSION_INVALID"
	| "SESSION_EXPIRED"
	| "ACTIVE_SUBSCRIPTION_EXISTS"
	| "CHARGE_IN_PROGRESS"
	| "NO_ACTIVE_SUBSCRIPTION"
	| "CARD_REGISTRATION_FAILED"
	| "BILLING_KEY_SAVE_FAILED"
	| "PAYMENT_FAILED"
	| "PAYMENT_PROCESSING"
	| "UPSTREAM_UNAVAILABLE"
	| "SUBSCRIPTION_UNAVAILABLE"
	| "FORBIDDEN"
	| "WEBHOOK_PERSIST_FAILED"
	| "INTERNAL";

/** `{ message, code }` 형태의 오류 응답을 만듭니다. */
export const billingError = (
	status: number,
	code: TBillingErrorCode,
	message: string,
	extra?: Record<string, unknown>,
) => NextResponse.json({ message, code, ...extra }, { status });

/** 인증 실패 응답입니다. */
export const unauthenticatedResponse = () =>
	billingError(401, "UNAUTHENTICATED", "로그인이 필요합니다.");

/** 결제 기능이 꺼져 있을 때 응답입니다. */
export const billingDisabledResponse = () =>
	billingError(503, "BILLING_DISABLED", "결제 기능을 사용할 수 없습니다.");
