import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAiLock, getAiLock } from "./aiLock";
import { AiRequestError } from "./aiRequest";
import { applyAiFailure } from "./applyAiFailure";

vi.mock("@web-memo/env", () => ({ CONFIG: { webUrl: "https://web" } }));
vi.mock("@web-memo/shared/utils/extension", () => ({
	getSupabaseClient: vi.fn(),
	SupabaseSessionRequiredError: class extends Error {},
}));

afterEach(() => clearAiLock());

describe("applyAiFailure", () => {
	it("무료 체험 소진은 초기화 시각과 함께 잠근다", () => {
		const failure = applyAiFailure(
			new AiRequestError(403, {
				code: "PAYMENT_REQUIRED",
				reason: "trial_exhausted",
				resetAt: "2027-01-01T00:00:00+09:00",
			}),
		);

		expect(failure).toEqual({ kind: "locked" });
		expect(getAiLock()).toMatchObject({
			reason: "trialExhausted",
			resetAt: "2027-01-01T00:00:00+09:00",
		});
	});

	it("구독 필요와 이용량 소진도 잠근다", () => {
		applyAiFailure(new AiRequestError(403, { code: "PAYMENT_REQUIRED" }));
		expect(getAiLock()?.reason).toBe("paymentRequired");

		applyAiFailure(
			new AiRequestError(429, {
				code: "AI_QUOTA",
				resetAt: "2027-01-04T00:00:00+09:00",
			}),
		);
		expect(getAiLock()?.reason).toBe("exhausted");
	});

	it("로그인 필요는 잠그지 않고 로그인 폴백을 가리킨다", () => {
		expect(applyAiFailure(new AiRequestError(401, {}))).toEqual({
			kind: "signin",
		});
		expect(getAiLock()).toBeNull();
	});

	it("동시 요청·일시 장애는 잠그지 않고 다시 시도 안내를 고른다", () => {
		expect(
			applyAiFailure(new AiRequestError(429, { code: "AI_BUSY" })),
		).toEqual({ kind: "retryLater", messageKey: "ai_error_busy" });
		expect(
			applyAiFailure(new AiRequestError(503, { code: "AI_UNAVAILABLE" })),
		).toEqual({ kind: "retryLater", messageKey: "ai_error_unavailable" });
		expect(getAiLock()).toBeNull();
	});

	it("알 수 없는 실패는 null로 돌려 기존 오류 처리에 맡긴다", () => {
		expect(applyAiFailure(new AiRequestError(500, {}))).toBeNull();
		expect(applyAiFailure(new Error("network"))).toBeNull();
	});
});
