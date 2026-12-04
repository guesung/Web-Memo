import {
	BillingAuthRequiredError,
	BillingRequestError,
} from "@web-memo/shared/hooks/billing";
import { describe, expect, it, vi } from "vitest";
import {
	getOutcomeFromError,
	getOutcomeFromStatus,
	parseCallbackParams,
} from "./callbackFlow";

const reader = (query: string) => new URLSearchParams(query);

// 구독 훅 배럴이 끌고 오는 env 모듈은 테스트에서 값이 없어 던지므로 막는다
vi.mock("@web-memo/env", () => ({ CONFIG: {} }));

describe("parseCallbackParams", () => {
	it("result=fail이면 확정 요청 없이 실패로 본다", () => {
		expect(
			parseCallbackParams(reader("result=fail&code=PAY_PROCESS_CANCELED")),
		).toEqual({
			kind: "fail",
		});
	});

	it("성공 리다이렉트의 네 값을 확정 요청 파라미터로 모은다", () => {
		expect(
			parseCallbackParams(
				reader("result=success&sessionId=s&state=t&authKey=a&customerKey=c"),
			),
		).toEqual({
			kind: "confirm",
			params: { sessionId: "s", state: "t", authKey: "a", customerKey: "c" },
		});
	});

	it("값이 빠졌거나 result가 없으면 invalid", () => {
		expect(parseCallbackParams(reader("result=success&sessionId=s"))).toEqual({
			kind: "invalid",
		});
		expect(parseCallbackParams(reader(""))).toEqual({ kind: "invalid" });
	});
});

describe("getOutcomeFromStatus", () => {
	it("200은 완료, 202는 결과 불명", () => {
		expect(getOutcomeFromStatus(200)).toEqual({ status: "success" });
		expect(getOutcomeFromStatus(202)).toEqual({ status: "unknown" });
	});
});

describe("getOutcomeFromError", () => {
	const error = (status: number, code?: string) =>
		new BillingRequestError(status, { code });

	it.each([
		[402, "PAYMENT_FAILED", { status: "failed", reason: "cardFailed" }],
		[400, "SESSION_EXPIRED", { status: "failed", reason: "invalid" }],
		[
			400,
			"CARD_REGISTRATION_FAILED",
			{ status: "failed", reason: "keySaveFailed" },
		],
		[
			503,
			"BILLING_KEY_SAVE_FAILED",
			{ status: "failed", reason: "keySaveFailed" },
		],
		[503, "BILLING_DISABLED", { status: "failed", reason: "unavailable" }],
		[409, "ACTIVE_SUBSCRIPTION_EXISTS", { status: "success" }],
		[409, "CHARGE_IN_PROGRESS", { status: "unknown" }],
		[503, "UPSTREAM_UNAVAILABLE", { status: "unknown" }],
		[500, undefined, { status: "unknown" }],
	] as const)("%s %s", (status, code, expected) => {
		expect(getOutcomeFromError(error(status, code))).toEqual(expected);
	});

	it("네트워크 오류는 결제 여부를 모르므로 결과 불명", () => {
		expect(getOutcomeFromError(new TypeError("Failed to fetch"))).toEqual({
			status: "unknown",
		});
	});

	it("세션이 없으면 요청 전이라 실패", () => {
		expect(getOutcomeFromError(new BillingAuthRequiredError())).toEqual({
			status: "failed",
			reason: "authRequired",
		});
	});
});
