import {
	BillingAuthRequiredError,
	BillingRequestError,
} from "@web-memo/shared/hooks/billing";

export interface IFConfirmParams {
	sessionId: string;
	state: string;
	authKey: string;
	customerKey: string;
}

/** 토스가 돌려보낸 URL에서 읽은 결과. 값 자체는 로그·화면에 남기지 않는다 */
export type TCallbackInput =
	| { kind: "fail" }
	| { kind: "invalid" }
	| { kind: "confirm"; params: IFConfirmParams };

export type TFailureReason =
	| "cancelled"
	| "cardFailed"
	| "keySaveFailed"
	| "invalid"
	| "unavailable"
	| "authRequired";

/**
 * 확정 요청의 결론.
 * unknown은 결제가 됐는지 아직 모르는 상태라 재결제를 권하지 않고 같은 확정 요청만 다시 확인한다.
 */
export type TConfirmOutcome =
	| { status: "success" }
	| { status: "unknown" }
	| { status: "failed"; reason: TFailureReason };

interface ISearchParamsReader {
	get: (name: string) => string | null;
}

export const parseCallbackParams = (
	searchParams: ISearchParamsReader,
): TCallbackInput => {
	if (searchParams.get("result") === "fail") return { kind: "fail" };
	if (searchParams.get("result") !== "success") return { kind: "invalid" };

	const sessionId = searchParams.get("sessionId");
	const state = searchParams.get("state");
	const authKey = searchParams.get("authKey");
	const customerKey = searchParams.get("customerKey");
	if (!sessionId || !state || !authKey || !customerKey) {
		return { kind: "invalid" };
	}

	return {
		kind: "confirm",
		params: { sessionId, state, authKey, customerKey },
	};
};

/** 확정 API가 2xx로 답했을 때의 결론. 200만 완료이고 그 밖(202 처리 중)은 결과 불명이다 */
export const getOutcomeFromStatus = (status: number): TConfirmOutcome =>
	status === 200 ? { status: "success" } : { status: "unknown" };

/**
 * 확정 API 실패를 결론으로 바꾼다.
 * @description 응답을 받지 못했거나 처음 보는 오류는 결제가 됐을 수 있으므로 실패로 단정하지 않는다.
 */
export const getOutcomeFromError = (error: unknown): TConfirmOutcome => {
	if (error instanceof BillingAuthRequiredError) {
		return { status: "failed", reason: "authRequired" };
	}
	if (!(error instanceof BillingRequestError)) return { status: "unknown" };

	const { status, body } = error;
	if (status === 402) return { status: "failed", reason: "cardFailed" };
	if (status === 400) {
		return {
			status: "failed",
			reason:
				body.code === "CARD_REGISTRATION_FAILED" ? "keySaveFailed" : "invalid",
		};
	}
	if (status === 409) {
		return body.code === "ACTIVE_SUBSCRIPTION_EXISTS"
			? { status: "success" }
			: { status: "unknown" };
	}
	if (status === 503 && body.code === "BILLING_KEY_SAVE_FAILED") {
		return { status: "failed", reason: "keySaveFailed" };
	}
	if (status === 503 && body.code === "BILLING_DISABLED") {
		return { status: "failed", reason: "unavailable" };
	}

	return { status: "unknown" };
};
