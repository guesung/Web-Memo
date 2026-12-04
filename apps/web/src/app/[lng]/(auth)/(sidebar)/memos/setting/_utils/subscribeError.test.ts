import {
	BillingAuthRequiredError,
	BillingRequestError,
} from "@web-memo/shared/hooks/billing";
import { describe, expect, it, vi } from "vitest";
import { getSubscribeErrorKind } from "./subscribeError";

// 구독 훅 배럴이 끌고 오는 env 모듈은 테스트에서 값이 없어 던지므로 막는다
vi.mock("@web-memo/env", () => ({ CONFIG: {} }));

describe("getSubscribeErrorKind", () => {
	it.each([
		[409, "CHARGE_IN_PROGRESS", "inProgress"],
		[409, "ACTIVE_SUBSCRIPTION_EXISTS", "alreadySubscribed"],
		[409, "PRICE_VERSION_MISMATCH", "versionMismatch"],
		[503, "BILLING_DISABLED", "unavailable"],
		[503, "UPSTREAM_UNAVAILABLE", "unavailable"],
		[401, "UNAUTHENTICATED", "authRequired"],
		[400, "BAD_REQUEST", "generic"],
	] as const)("%s %s → %s", (status, code, expected) => {
		expect(
			getSubscribeErrorKind(new BillingRequestError(status, { code })),
		).toBe(expected);
	});

	it("세션이 없으면 로그인 안내", () => {
		expect(getSubscribeErrorKind(new BillingAuthRequiredError())).toBe(
			"authRequired",
		);
	});

	it("알 수 없는 오류는 일반 안내", () => {
		expect(getSubscribeErrorKind(new TypeError("fetch failed"))).toBe(
			"generic",
		);
	});
});
