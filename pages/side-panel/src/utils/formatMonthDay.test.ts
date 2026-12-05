import { describe, expect, it } from "vitest";
import { formatMonthDay } from "./formatMonthDay";

describe("formatMonthDay", () => {
	it("시간대와 무관하게 서울 달력 날짜로 바꾼다", () => {
		// UTC 12월 31일 16시는 서울 1월 1일 01시다.
		expect(formatMonthDay("2026-12-31T16:00:00Z", "ko")).toBe("1월 1일");
		expect(formatMonthDay("2026-12-31T16:00:00Z", "en-US")).toBe("January 1");
	});

	it("비었거나 읽을 수 없으면 null이다", () => {
		expect(formatMonthDay(null, "ko")).toBeNull();
		expect(formatMonthDay("not-a-date", "ko")).toBeNull();
	});
});
