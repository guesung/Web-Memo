import { describe, expect, it } from "vitest";
import {
	addOneMonthKst,
	buildInitialChargeKey,
	buildRenewalChargeKey,
	computeChargePeriod,
	getKstDayOfMonth,
	getNextKstMonthStart,
	isInitialChargeKey,
	parseRenewalChargeKey,
} from "./period";

/** KST 시각을 UTC Date로 만든다. */
const kst = (iso: string) => new Date(`${iso}+09:00`);

describe("청구일 anchor 계산 (KST 월간 달력)", () => {
	it("anchor 31일: 1/31 → 2/28 → 3/31로 되살아난다", () => {
		const jan = kst("2027-01-31T10:00:00");
		const feb = addOneMonthKst(jan, 31);
		const mar = addOneMonthKst(feb, 31);

		expect(feb.toISOString()).toBe(kst("2027-02-28T10:00:00").toISOString());
		expect(mar.toISOString()).toBe(kst("2027-03-31T10:00:00").toISOString());
	});

	it("윤년 2월은 29일로 보정한다", () => {
		expect(addOneMonthKst(kst("2028-01-30T09:00:00"), 30).toISOString()).toBe(
			kst("2028-02-29T09:00:00").toISOString(),
		);
	});

	it("12월에서 다음 해 1월로 넘어간다", () => {
		expect(addOneMonthKst(kst("2026-12-15T00:00:00"), 15).toISOString()).toBe(
			kst("2027-01-15T00:00:00").toISOString(),
		);
	});

	it("UTC 날짜와 KST 날짜가 다른 시각은 KST 일을 anchor로 삼는다", () => {
		// 2026-12-01 00:30 KST = 2026-11-30 15:30 UTC
		const instant = kst("2026-12-01T00:30:00");

		expect(getKstDayOfMonth(instant)).toBe(1);
		expect(addOneMonthKst(instant, 1).toISOString()).toBe(
			kst("2027-01-01T00:30:00").toISOString(),
		);
	});

	it("첫 청구 기간은 승인 시각부터 한 달이고 anchor는 승인일이다", () => {
		const approvedAt = kst("2026-12-30T12:00:00");
		const period = computeChargePeriod({
			idempotencyKey: buildInitialChargeKey("nonce"),
			approvedAt,
			anchorDay: 1,
		});

		expect(period.start.toISOString()).toBe(approvedAt.toISOString());
		expect(period.end.toISOString()).toBe(
			kst("2027-01-30T12:00:00").toISOString(),
		);
	});

	it("갱신은 승인이 늦어도 직전 기간 종료 시각(원장)부터 이어 붙인다", () => {
		const previousEnd = kst("2027-02-28T10:00:00");
		const period = computeChargePeriod({
			idempotencyKey: buildRenewalChargeKey("user-1", previousEnd),
			approvedAt: kst("2027-03-02T09:00:00"),
			anchorDay: 31,
		});

		expect(period.start.toISOString()).toBe(previousEnd.toISOString());
		expect(period.end.toISOString()).toBe(
			kst("2027-03-31T10:00:00").toISOString(),
		);
	});
});

describe("청구 멱등 키", () => {
	it("갱신 키는 사용자와 직전 기간 종료 시각으로 결정된다(같은 기간 = 같은 키)", () => {
		const key = buildRenewalChargeKey("user-1", "2027-01-31T01:00:00+00:00");

		expect(key).toBe("renew:user-1:2027-01-31T01:00:00.000Z");
		expect(
			buildRenewalChargeKey("user-1", new Date("2027-01-31T01:00:00Z")),
		).toBe(key);
		expect(parseRenewalChargeKey(key)?.toISOString()).toBe(
			"2027-01-31T01:00:00.000Z",
		);
	});

	it("첫 청구 키는 갱신으로 해석되지 않는다", () => {
		const key = buildInitialChargeKey("abc");

		expect(isInitialChargeKey(key)).toBe(true);
		expect(parseRenewalChargeKey(key)).toBeNull();
	});
});

describe("무료 AI 체험 초기화 시각", () => {
	it("다음 KST 달력 월의 시작이다", () => {
		expect(getNextKstMonthStart(kst("2026-12-31T23:59:00")).toISOString()).toBe(
			kst("2027-01-01T00:00:00").toISOString(),
		);
		expect(
			getNextKstMonthStart(new Date("2026-12-31T14:59:59Z")).toISOString(),
		).toBe(kst("2027-01-01T00:00:00").toISOString());
	});
});
