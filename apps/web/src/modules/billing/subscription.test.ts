import { describe, expect, it } from "vitest";
import { isAiAvailable } from "./subscription";

const entitlement = {
	plan: "free_trial" as const,
	periodStart: "2026-11-30T15:00:00.000Z",
	periodEnd: "2026-12-31T15:00:00.000Z",
	usedCount: 0,
	usedCostMicros: 0,
	countLimit: 10,
	costLimitMicros: 40_000_000,
};

describe("aiAvailable", () => {
	it("횟수·원가 여유가 모두 있어야 true", () => {
		expect(isAiAvailable(entitlement, 2_000_000)).toBe(true);
		expect(isAiAvailable({ ...entitlement, usedCount: 10 }, 2_000_000)).toBe(
			false,
		);
		expect(
			isAiAvailable({ ...entitlement, usedCostMicros: 39_000_000 }, 2_000_000),
		).toBe(false);
	});

	it("단가를 알 수 없으면 호출하지 않으므로 false", () => {
		expect(isAiAvailable(entitlement, null)).toBe(false);
	});
});
