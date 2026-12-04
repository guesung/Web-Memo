import { describe, expect, it } from "vitest";
import {
	formatMonthDay,
	getMemoUsagePercent,
	getSubscriptionKind,
} from "./subscriptionView";

describe("getSubscriptionKind", () => {
	it.each([
		["free", false, "free"],
		["active", false, "active"],
		["active", true, "cancelScheduled"],
		["past_due", false, "pastDue"],
		["processing", false, "processing"],
		["processing", true, "processing"],
	] as const)(
		"%s · 해지 예약 %s → %s",
		(status, cancelAtPeriodEnd, expected) => {
			expect(getSubscriptionKind({ status, cancelAtPeriodEnd })).toBe(expected);
		},
	);
});

describe("formatMonthDay", () => {
	it("KST 기준 월/일을 언어에 맞게 만든다", () => {
		// 2027-01-03T16:00Z = KST 1월 4일 01시
		expect(formatMonthDay("2027-01-03T16:00:00Z", "ko")).toBe("1월 4일");
		expect(formatMonthDay("2027-01-03T16:00:00Z", "en")).toBe("January 4");
	});

	it("값이 없거나 잘못되면 null", () => {
		expect(formatMonthDay(null, "ko")).toBeNull();
		expect(formatMonthDay("not-a-date", "ko")).toBeNull();
	});
});

describe("getMemoUsagePercent", () => {
	it("한도가 없으면 막대를 그리지 않는다", () => {
		expect(getMemoUsagePercent(38, null)).toBeNull();
	});

	it("한도 대비 비율을 100까지만 채운다", () => {
		expect(getMemoUsagePercent(38, 50)).toBe(76);
		expect(getMemoUsagePercent(138, 50)).toBe(100);
	});
});
