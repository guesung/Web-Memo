import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JEV_MAX_CHOICES } from "./constant";

const mocks = vi.hoisted(() => ({
	systemOne: vi.fn(),
	captureException: vi.fn(),
	consoleInfo: vi.fn(),
	authenticateRequest: vi.fn(),
	reserveAiUsage: vi.fn(),
	settleAiUsage: vi.fn(),
	releaseAiUsage: vi.fn(),
}));

vi.mock("@src/modules/billing/auth", () => ({
	authenticateRequest: mocks.authenticateRequest,
}));

vi.mock("@src/modules/billing/aiUsage", () => ({
	AI_MAX_INPUT_CHARS: 12000,
	AI_MAX_OUTPUT_TOKENS: 1000,
	calculateAiCostMicros: () => 0,
	reserveAiUsage: mocks.reserveAiUsage,
	settleAiUsage: mocks.settleAiUsage,
	releaseAiUsage: mocks.releaseAiUsage,
}));

vi.mock("@typesafe-ai/sdk", () => ({
	choice: (instructions: string, criteria: Record<string, string>) => ({
		type: "choice",
		instructions,
		criteria,
	}),
	TypeSafeClient: class {
		systemOne = mocks.systemOne;
	},
	APITimeoutError: class extends Error {},
}));

vi.mock("@sentry/nextjs", () => ({
	captureException: mocks.captureException,
}));

vi.mock("@web-memo/shared/constants", () => ({
	CHROME_EXTENSION_ID: "test-extension-id",
}));

vi.mock("@web-memo/shared/utils", () => ({
	createErrorReporter: () => vi.fn(),
}));

const createRequest = (existingCategories = [{ id: 10, name: "개발" }]) =>
	new NextRequest("http://localhost/api/openai/category", {
		method: "POST",
		headers: {
			origin: "chrome-extension://test-extension-id",
			"content-type": "application/json",
		},
		body: JSON.stringify({
			pageTitle: "TypeScript",
			pageUrl: "https://example.com",
			pageContent: "Article excerpt",
			memoText: "Useful article",
			existingCategories,
			pageLanguage: "ko",
		}),
	});

describe("POST /api/openai/category", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.stubEnv("TYPESAFE_API_KEY", "test-jev-key");
		mocks.systemOne.mockReset();
		mocks.captureException.mockReset();
		mocks.consoleInfo.mockReset();
		mocks.authenticateRequest
			.mockReset()
			.mockResolvedValue({ status: "ok", userId: "user-1" });
		mocks.settleAiUsage.mockReset();
		mocks.reserveAiUsage.mockReset().mockResolvedValue({
			allowed: true,
			reservationId: "reservation-1",
			pricing: {},
			reservedMicros: 2_000_000,
		});
		vi.spyOn(console, "info").mockImplementation(mocks.consoleInfo);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
	});

	it("Jev가 고른 기존 카테고리를 낮은 confidence에도 제안합니다", async () => {
		vi.stubEnv("OPENAI_API_KEY", "");
		mocks.systemOne.mockResolvedValue({
			answers: { category: { choice: "c10", confidence: 0.42 } },
		});
		const { POST } = await import("./route");

		const response = await POST(createRequest());

		expect((await response.json()).suggestion).toEqual({
			categoryName: "개발",
			isExisting: true,
			existingCategoryId: 10,
			confidence: 0.42,
			source: "jev",
		});
		expect(mocks.consoleInfo).toHaveBeenCalledWith(
			"Category suggestion result",
			expect.objectContaining({
				resultSource: "jev",
				noSuggestionReason: null,
				jevChoiceType: "existing",
				jevConfidence: 0.42,
				jevDurationMs: expect.any(Number),
				totalDurationMs: expect.any(Number),
			}),
		);
	});

	it.each([
		{
			choice: "NONE",
			confidence: 0.99,
			reason: "jev_unknown_choice",
			choiceType: "unknown",
		},
		{
			choice: "c999",
			confidence: 0.99,
			reason: "jev_unknown_choice",
			choiceType: "unknown",
		},
		{
			choice: "c10",
			confidence: Number.NaN,
			reason: "jev_invalid_confidence",
			choiceType: "existing",
		},
	])(
		"알 수 없는 선택이나 유효하지 않은 confidence면 null을 반환합니다",
		async (answer) => {
			mocks.systemOne.mockResolvedValue({ answers: { category: answer } });
			const { POST } = await import("./route");

			const response = await POST(createRequest());

			expect((await response.json()).suggestion).toBeNull();
			expect(mocks.consoleInfo).toHaveBeenCalledWith(
				"Category suggestion result",
				expect.objectContaining({
					resultSource: "none",
					noSuggestionReason: answer.reason,
					jevChoiceType: answer.choiceType,
					jevConfidence: Number.isFinite(answer.confidence)
						? answer.confidence
						: null,
				}),
			);
		},
	);

	it.each([
		{ timeout: false, reason: "jev_error" },
		{ timeout: true, reason: "jev_timeout" },
	])(
		"Jev 오류와 타임아웃을 구분하고 null을 반환합니다",
		async ({ timeout, reason }) => {
			const { APITimeoutError } = await import("@typesafe-ai/sdk");
			mocks.systemOne.mockRejectedValue(
				timeout ? new APITimeoutError(3000) : new Error("network error"),
			);
			const { POST } = await import("./route");

			const response = await POST(createRequest());

			expect((await response.json()).suggestion).toBeNull();
			expect(mocks.captureException).toHaveBeenCalledOnce();
			expect(mocks.consoleInfo).toHaveBeenCalledWith(
				"Category suggestion result",
				expect.objectContaining({ noSuggestionReason: reason }),
			);
		},
	);

	it("로그에는 페이지 본문과 메모 원문을 남기지 않습니다", async () => {
		mocks.systemOne.mockResolvedValue({
			answers: { category: { choice: "c10", confidence: 0.9 } },
		});
		const { POST } = await import("./route");

		await POST(createRequest());

		const serializedLog = JSON.stringify(mocks.consoleInfo.mock.calls);
		expect(serializedLog).not.toContain("Article excerpt");
		expect(serializedLog).not.toContain("Useful article");
		expect(serializedLog).not.toContain("개발");
		expect(serializedLog).not.toContain("c10");
	});

	it("Jev 키가 없거나 카테고리가 0개 또는 255개 초과면 null을 반환합니다", async () => {
		vi.stubEnv("TYPESAFE_API_KEY", "");
		const { POST } = await import("./route");
		const tooManyCategories = Array.from(
			{ length: JEV_MAX_CHOICES + 1 },
			(_, index) => ({
				id: index + 1,
				name: `Category ${index + 1}`,
			}),
		);

		const missingKeyResponse = await POST(createRequest());
		const noCategoriesResponse = await POST(createRequest([]));
		const tooManyCategoriesResponse = await POST(
			createRequest(tooManyCategories),
		);

		expect((await missingKeyResponse.json()).suggestion).toBeNull();
		expect((await noCategoriesResponse.json()).suggestion).toBeNull();
		expect((await tooManyCategoriesResponse.json()).suggestion).toBeNull();
		expect(mocks.systemOne).not.toHaveBeenCalled();
		expect(mocks.captureException).toHaveBeenCalledOnce();
	});

	it("허용되지 않은 Origin과 잘못된 요청 형식을 구분해 기록합니다", async () => {
		const { POST } = await import("./route");
		const forbiddenRequest = createRequest();
		forbiddenRequest.headers.set("origin", "https://example.com");
		const invalidRequest = createRequest();
		vi.spyOn(invalidRequest, "json").mockResolvedValue({
			memoText: "Private memo",
		});

		const forbiddenResponse = await POST(forbiddenRequest);
		const invalidResponse = await POST(invalidRequest);

		expect(forbiddenResponse.status).toBe(403);
		expect(invalidResponse.status).toBe(400);
		expect(mocks.consoleInfo.mock.calls[0][1].noSuggestionReason).toBe(
			"invalid_origin",
		);
		expect(mocks.consoleInfo.mock.calls[1][1].noSuggestionReason).toBe(
			"invalid_request",
		);
		expect(JSON.stringify(mocks.consoleInfo.mock.calls)).not.toContain(
			"Private memo",
		);
	});

	it("잘못된 JSON과 예기치 않은 오류에서도 원문을 Sentry에 전송하지 않습니다", async () => {
		const { POST } = await import("./route");
		const invalidJsonRequest = createRequest();
		vi.spyOn(invalidJsonRequest, "json").mockRejectedValue(
			new SyntaxError("Private memo in malformed JSON"),
		);
		const unexpectedErrorRequest = createRequest();
		vi.spyOn(unexpectedErrorRequest, "json").mockRejectedValue(
			new Error("Private memo in unexpected error"),
		);

		const invalidJsonResponse = await POST(invalidJsonRequest);
		const unexpectedErrorResponse = await POST(unexpectedErrorRequest);

		expect(invalidJsonResponse.status).toBe(400);
		expect(unexpectedErrorResponse.status).toBe(500);
		expect(mocks.consoleInfo.mock.calls[0][1].noSuggestionReason).toBe(
			"invalid_json",
		);
		expect(mocks.consoleInfo.mock.calls[1][1].noSuggestionReason).toBe(
			"request_error",
		);
		expect(mocks.captureException).toHaveBeenCalledOnce();
		expect((mocks.captureException.mock.calls[0][0] as Error).message).toBe(
			"Category suggestion request failed",
		);
		expect(mocks.captureException.mock.calls[0][1]).toEqual({
			tags: { cause: "Error" },
		});
		expect(JSON.stringify(mocks.consoleInfo.mock.calls)).not.toContain(
			"Private memo",
		);
	});
	it("로그인하지 않았으면 401이고 Jev를 부르지 않습니다", async () => {
		mocks.authenticateRequest.mockResolvedValue({ status: "unauthenticated" });
		const { POST } = await import("./route");

		const response = await POST(createRequest());

		expect(response.status).toBe(401);
		expect((await response.json()).code).toBe("UNAUTHENTICATED");
		expect(mocks.systemOne).not.toHaveBeenCalled();
	});

	it("무료 체험을 소진했으면 403 PAYMENT_REQUIRED(trial_exhausted, resetAt)이고 Jev를 부르지 않습니다", async () => {
		mocks.reserveAiUsage.mockResolvedValue({
			allowed: false,
			denial: { kind: "trial_exhausted", resetAt: "2027-01-01T00:00:00.000Z" },
		});
		const { POST } = await import("./route");

		const response = await POST(createRequest());
		const body = await response.json();

		expect(response.status).toBe(403);
		expect(body).toMatchObject({
			code: "PAYMENT_REQUIRED",
			reason: "trial_exhausted",
			resetAt: "2027-01-01T00:00:00.000Z",
		});
		expect(mocks.systemOne).not.toHaveBeenCalled();
	});

	it("유료 한도에 닿으면 429 AI_QUOTA입니다", async () => {
		mocks.reserveAiUsage.mockResolvedValue({
			allowed: false,
			denial: { kind: "quota", resetAt: "2027-01-04T00:00:00.000Z" },
		});
		const { POST } = await import("./route");

		const response = await POST(createRequest());

		expect(response.status).toBe(429);
		expect(await response.json()).toMatchObject({
			code: "AI_QUOTA",
			resetAt: "2027-01-04T00:00:00.000Z",
		});
	});

	it("Jev를 부른 뒤에는 예약을 상한으로 정산하고, 카테고리가 없으면 예약하지 않습니다", async () => {
		mocks.systemOne.mockResolvedValue({
			answers: { category: { choice: "c10", confidence: 0.9 } },
		});
		const { POST } = await import("./route");

		await POST(createRequest());
		expect(mocks.settleAiUsage).toHaveBeenCalledWith(
			"reservation-1",
			2_000_000,
		);

		mocks.reserveAiUsage.mockClear();
		await POST(createRequest([]));
		expect(mocks.reserveAiUsage).not.toHaveBeenCalled();
	});
});
