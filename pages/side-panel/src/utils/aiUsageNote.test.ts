import type { IFSubscriptionSummary } from "@web-memo/shared/hooks/billing";
import { describe, expect, it } from "vitest";
import { getAiUsageNote } from "./aiUsageNote";

const summary = (
	overrides: Partial<IFSubscriptionSummary>,
): IFSubscriptionSummary => ({
	plan: "free",
	status: "free",
	paidThrough: null,
	nextBillingAt: null,
	cancelAtPeriodEnd: false,
	memoCount: 0,
	memoLimit: 50,
	memoLimitGraceUntil: null,
	aiUsed: 0,
	aiLimit: 0,
	aiAvailable: true,
	aiFreeUsed: 0,
	aiFreeLimit: 10,
	aiResetAt: null,
	cardMasked: null,
	...overrides,
});

describe("getAiUsageNote", () => {
	it("무료 체험은 남은 횟수를 말한다", () => {
		expect(getAiUsageNote(summary({ aiFreeUsed: 7 }))).toEqual({
			kind: "freeRemaining",
			remaining: 3,
		});
	});

	it("남은 횟수는 0 밑으로 내려가지 않는다", () => {
		expect(getAiUsageNote(summary({ aiFreeUsed: 12 }))).toEqual({
			kind: "freeRemaining",
			remaining: 0,
		});
	});

	it("구독자는 분모 없이 사용 횟수와 초기화 시각만 말한다", () => {
		expect(
			getAiUsageNote(
				summary({
					plan: "paid",
					status: "active",
					aiUsed: 12,
					aiLimit: 30,
					aiFreeLimit: 0,
					aiResetAt: "2027-01-04T00:00:00+09:00",
				}),
			),
		).toEqual({
			kind: "paidUsed",
			used: 12,
			resetAt: "2027-01-04T00:00:00+09:00",
		});
	});

	it("조회하지 못했거나 한도가 없으면 생략한다", () => {
		expect(getAiUsageNote(undefined)).toBeNull();
		expect(getAiUsageNote(summary({ aiFreeLimit: 0 }))).toBeNull();
	});
});
