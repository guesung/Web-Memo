import {
	BillingAuthRequiredError,
	BillingRequestError,
} from "@web-memo/shared/hooks/billing";

export type TSubscribeErrorKind =
	| "inProgress"
	| "alreadySubscribed"
	| "versionMismatch"
	| "unavailable"
	| "authRequired"
	| "generic";

/** 결제 세션 생성 실패를 사용자에게 보여 줄 안내 종류로 바꾼다. */
export const getSubscribeErrorKind = (error: unknown): TSubscribeErrorKind => {
	if (error instanceof BillingAuthRequiredError) return "authRequired";
	if (!(error instanceof BillingRequestError)) return "generic";

	switch (error.body.code) {
		case "CHARGE_IN_PROGRESS":
			return "inProgress";
		case "ACTIVE_SUBSCRIPTION_EXISTS":
			return "alreadySubscribed";
		case "PRICE_VERSION_MISMATCH":
			return "versionMismatch";
		case "BILLING_DISABLED":
		case "UPSTREAM_UNAVAILABLE":
			return "unavailable";
		case "UNAUTHENTICATED":
			return "authRequired";
		default:
			return "generic";
	}
};
