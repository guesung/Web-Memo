import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	settleAiUsage: vi.fn(),
	releaseAiUsage: vi.fn(),
	reserveAiUsage: vi.fn(),
}));

vi.mock("@web-memo/env", () => ({
	CONFIG: { webUrl: "https://webmemo.example", buildEnv: "development" },
}));
vi.mock("@sentry/nextjs", () => ({
	captureException: vi.fn(),
	flush: vi.fn(),
}));
vi.mock("@src/modules/billing/auth", () => ({ authenticateRequest: vi.fn() }));
vi.mock("@src/modules/billing/aiUsage", () => ({
	AI_MAX_INPUT_CHARS: 12000,
	AI_MAX_OUTPUT_TOKENS: 1000,
	calculateAiCostMicros: (
		_pricing: unknown,
		usage: { promptTokens: number; completionTokens: number },
	) => usage.promptTokens * 10 + usage.completionTokens * 100,
	reserveAiUsage: mocks.reserveAiUsage,
	settleAiUsage: mocks.settleAiUsage,
	releaseAiUsage: mocks.releaseAiUsage,
}));

const {
	createAiDenialResponse,
	finishAiReservation,
	limitMessagesToInputBudget,
	reserveAiForRequest,
} = await import("./util");

const reservation = {
	reservationId: "r1",
	pricing: {} as never,
	reservedMicros: 3_000_000,
};

beforeEach(() => {
	mocks.settleAiUsage.mockReset();
	mocks.releaseAiUsage.mockReset();
	mocks.reserveAiUsage.mockReset();
});

describe("AI 거절 응답 계약", () => {
	it("무료 체험 소진: 403 PAYMENT_REQUIRED + reason + resetAt, 기존 error 필드 유지", async () => {
		const response = createAiDenialResponse({
			kind: "trial_exhausted",
			resetAt: "R",
		});
		const body = await response.json();

		expect(response.status).toBe(403);
		expect(body).toMatchObject({
			code: "PAYMENT_REQUIRED",
			reason: "trial_exhausted",
			resetAt: "R",
		});
		expect(body.error).toBe(body.message);
		expect(response.headers.get("Access-Control-Allow-Headers")).toContain(
			"Authorization",
		);
	});

	it("비구독·체험 불가: 403 PAYMENT_REQUIRED(reason 없음)", async () => {
		const response = createAiDenialResponse({ kind: "payment_required" });
		const body = await response.json();

		expect(response.status).toBe(403);
		expect(body.code).toBe("PAYMENT_REQUIRED");
		expect(body.reason).toBeUndefined();
	});

	it("유료 한도: 429 AI_QUOTA + resetAt, 동시 요청: 429 AI_BUSY, 그 외: 503", async () => {
		const quota = createAiDenialResponse({ kind: "quota", resetAt: "R" });
		expect(quota.status).toBe(429);
		expect(await quota.json()).toMatchObject({
			code: "AI_QUOTA",
			resetAt: "R",
		});
		expect((await createAiDenialResponse({ kind: "busy" }).json()).code).toBe(
			"AI_BUSY",
		);
		expect(createAiDenialResponse({ kind: "pricing_unavailable" }).status).toBe(
			503,
		);
		expect(createAiDenialResponse({ kind: "unavailable" }).status).toBe(503);
	});

	it("예약 거절이면 호출하지 않고 거절 응답을 돌려준다", async () => {
		mocks.reserveAiUsage.mockResolvedValue({
			allowed: false,
			denial: { kind: "busy" },
		});
		const result = await reserveAiForRequest("u1", "summary");

		expect(result.ok).toBe(false);
	});
});

describe("예약 정산", () => {
	it("정상 완료는 실제 사용량으로 정산한다", async () => {
		await finishAiReservation(reservation, {
			kind: "completed",
			usage: { promptTokens: 10, completionTokens: 2 },
		});
		expect(mocks.settleAiUsage).toHaveBeenCalledWith("r1", 300);
	});

	it("사용량을 모르거나 스트림이 중단되면 예약 상한으로 정산한다", async () => {
		await finishAiReservation(reservation, { kind: "completed" });
		await finishAiReservation(reservation, { kind: "unknown" });
		expect(mocks.settleAiUsage).toHaveBeenNthCalledWith(1, "r1", 3_000_000);
		expect(mocks.settleAiUsage).toHaveBeenNthCalledWith(2, "r1", 3_000_000);
		expect(mocks.releaseAiUsage).not.toHaveBeenCalled();
	});

	it("호출 전에 거절된 요청만 예약을 돌려준다", async () => {
		await finishAiReservation(reservation, { kind: "rejected_before_billing" });
		expect(mocks.releaseAiUsage).toHaveBeenCalledWith("r1");
		expect(mocks.settleAiUsage).not.toHaveBeenCalled();
	});
});

describe("입력 상한", () => {
	it("상한 이하면 그대로 둔다", () => {
		const messages = [{ role: "user", content: "짧은 글" }];

		expect(limitMessagesToInputBudget(messages, 100)).toBe(messages);
	});

	it("넘으면 가장 긴 메시지의 뒤를 잘라 전체를 상한에 맞춘다", () => {
		const messages = [
			{ role: "system", content: "지시" },
			{ role: "user", content: "가".repeat(50) },
		];
		const limited = limitMessagesToInputBudget(messages, 20);

		expect(limited[0].content).toBe("지시");
		expect(limited[1].content).toHaveLength(18);
	});
});
