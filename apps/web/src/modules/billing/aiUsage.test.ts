import { afterEach, describe, expect, it, vi } from "vitest";
import {
	AI_MAX_INPUT_TOKENS,
	AI_MAX_OUTPUT_TOKENS,
	calculateAiCostMicros,
	calculateMaxReservationMicros,
	decideAiAccess,
	type IFAiEntitlement,
	mapReserveError,
	readAiPricing,
} from "./aiUsage";

const pricing = {
	version: "v1",
	inputUsdPerMillionTokens: 0.15,
	outputUsdPerMillionTokens: 0.6,
	usdToKrw: 1400,
};

const entitlement = (overrides: Partial<IFAiEntitlement>): IFAiEntitlement => ({
	plan: "free_trial",
	periodStart: "2026-11-30T15:00:00.000Z",
	periodEnd: "2026-12-31T15:00:00.000Z",
	usedCount: 0,
	usedCostMicros: 0,
	countLimit: 10,
	costLimitMicros: 40_000_000,
	...overrides,
});

afterEach(() => vi.unstubAllEnvs());

describe("AI 비용 환산", () => {
	it("토큰 사용량을 원화 마이크로 단위로 올림한다", () => {
		// (1000*0.15 + 100*0.6) * 1400 = 294000
		expect(
			calculateAiCostMicros(pricing, {
				promptTokens: 1000,
				completionTokens: 100,
			}),
		).toBe(294_000);
	});

	it("예약은 입력 6,000·출력 1,000 토큰 상한 기준이다", () => {
		expect(calculateMaxReservationMicros(pricing)).toBe(
			calculateAiCostMicros(pricing, {
				promptTokens: AI_MAX_INPUT_TOKENS,
				completionTokens: AI_MAX_OUTPUT_TOKENS,
			}),
		);
	});

	it("단가 버전이나 환율이 없으면 단가를 읽지 못한다(호출하지 않음)", () => {
		vi.stubEnv("OPENAI_PRICE_VERSION", "");
		vi.stubEnv("OPENAI_INPUT_USD_PER_MTOK", "0.15");
		vi.stubEnv("OPENAI_OUTPUT_USD_PER_MTOK", "0.6");
		vi.stubEnv("OPENAI_USD_TO_KRW_RATE", "1400");
		expect(readAiPricing()).toBeNull();

		vi.stubEnv("OPENAI_PRICE_VERSION", "v1");
		vi.stubEnv("OPENAI_USD_TO_KRW_RATE", "abc");
		expect(readAiPricing()).toBeNull();

		vi.stubEnv("OPENAI_USD_TO_KRW_RATE", "1400");
		expect(readAiPricing()?.version).toBe("v1");
	});
});

describe("AI entitlement 판정", () => {
	it("무료 체험이 남아 있으면 허용한다", () => {
		expect(
			decideAiAccess(
				entitlement({ usedCount: 9, usedCostMicros: 20_000_000 }),
				2_000_000,
			),
		).toEqual({ allowed: true });
	});

	it("무료 10회를 쓰면 trial_exhausted와 다음 초기화 시각을 준다", () => {
		expect(decideAiAccess(entitlement({ usedCount: 10 }), 2_000_000)).toEqual({
			allowed: false,
			denial: { kind: "trial_exhausted", resetAt: "2026-12-31T15:00:00.000Z" },
		});
	});

	it("무료 원가 40원 상한에 닿으면 횟수가 남아도 trial_exhausted", () => {
		expect(
			decideAiAccess(
				entitlement({ usedCount: 3, usedCostMicros: 39_000_000 }),
				2_000_000,
			),
		).toMatchObject({
			allowed: false,
			denial: { kind: "trial_exhausted" },
		});
	});

	it("한 건 예약 비용이 무료 상한보다 크면 체험 불가(payment_required)", () => {
		expect(decideAiAccess(entitlement({}), 41_000_000)).toEqual({
			allowed: false,
			denial: { kind: "payment_required" },
		});
	});

	it("유료는 30회 또는 100원 중 먼저 닿는 쪽에서 quota", () => {
		const paid = entitlement({
			plan: "paid",
			countLimit: 30,
			costLimitMicros: 100_000_000,
			periodEnd: "2027-01-04T10:00:00.000Z",
		});

		expect(
			decideAiAccess(
				{ ...paid, usedCount: 29, usedCostMicros: 10_000_000 },
				2_000_000,
			),
		).toEqual({ allowed: true });
		expect(decideAiAccess({ ...paid, usedCount: 30 }, 2_000_000)).toEqual({
			allowed: false,
			denial: { kind: "quota", resetAt: "2027-01-04T10:00:00.000Z" },
		});
		expect(
			decideAiAccess(
				{ ...paid, usedCount: 5, usedCostMicros: 99_000_000 },
				2_000_000,
			),
		).toMatchObject({
			allowed: false,
			denial: { kind: "quota" },
		});
	});
});

describe("reserve_ai_usage 오류 매핑", () => {
	it.each([
		["AI_TRIAL_EXHAUSTED", { kind: "trial_exhausted", resetAt: "R" }],
		["AI_TRIAL_UNAVAILABLE", { kind: "payment_required" }],
		["AI_USAGE_LIMIT_EXCEEDED", { kind: "quota", resetAt: "R" }],
		["AI_COST_LIMIT_EXCEEDED", { kind: "quota", resetAt: "R" }],
		["AI_REQUEST_IN_FLIGHT", { kind: "busy" }],
		["something else", { kind: "unavailable" }],
		[undefined, { kind: "unavailable" }],
	])("%s", (message, expected) => {
		expect(mapReserveError(message, "R")).toEqual(expected);
	});
});
