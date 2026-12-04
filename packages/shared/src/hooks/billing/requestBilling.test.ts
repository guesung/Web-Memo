import { afterEach, describe, expect, it, vi } from "vitest";
import type { MemoSupabaseClient } from "../../types";
import {
	BillingAuthRequiredError,
	BillingRequestError,
	getAiLockReason,
	requestBilling,
} from "./requestBilling";

const clientWith = (token: string | null) =>
	({
		auth: {
			getSession: async () => ({
				data: { session: token ? { access_token: token } : null },
				error: null,
			}),
		},
	}) as unknown as MemoSupabaseClient;

afterEach(() => vi.unstubAllGlobals());

describe("requestBilling", () => {
	it("세션이 없으면 요청을 보내지 않는다", async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);
		await expect(
			requestBilling({
				supabaseClient: clientWith(null),
				path: "subscription",
			}),
		).rejects.toBeInstanceOf(BillingAuthRequiredError);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("access token을 붙이고 캐시하지 않는다", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(new Response(JSON.stringify({ plan: "free" })));
		vi.stubGlobal("fetch", fetchMock);
		const result = await requestBilling({
			supabaseClient: clientWith("tok"),
			baseUrl: "https://web",
			path: "subscription",
		});
		expect(fetchMock.mock.calls[0][0]).toBe(
			"https://web/api/billing/subscription",
		);
		const init = fetchMock.mock.calls[0][1] as RequestInit;
		expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tok");
		expect(init.cache).toBe("no-store");
		expect(result.body).toEqual({ plan: "free" });
	});

	it("2xx가 아니면 상태와 본문을 담아 던진다", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(
				new Response(JSON.stringify({ code: "CHARGE_IN_PROGRESS" }), {
					status: 409,
				}),
			),
		);
		const error = await requestBilling({
			supabaseClient: clientWith("tok"),
			path: "session",
		}).catch((e) => e);
		expect(error).toBeInstanceOf(BillingRequestError);
		expect(error.status).toBe(409);
		expect(error.body.code).toBe("CHARGE_IN_PROGRESS");
	});
});

describe("getAiLockReason", () => {
	it("상태 코드와 code로 잠금 사유를 고른다", () => {
		expect(getAiLockReason(401, {})).toBe("unauthenticated");
		expect(
			getAiLockReason(403, {
				code: "PAYMENT_REQUIRED",
				reason: "trial_exhausted",
			}),
		).toBe("trialExhausted");
		expect(getAiLockReason(403, { code: "PAYMENT_REQUIRED" })).toBe(
			"paymentRequired",
		);
		expect(getAiLockReason(429, { code: "AI_QUOTA" })).toBe("exhausted");
		expect(getAiLockReason(429, { code: "AI_BUSY" })).toBe("busy");
		expect(getAiLockReason(503, { code: "AI_UNAVAILABLE" })).toBe(
			"unavailable",
		);
		expect(getAiLockReason(500, {})).toBeNull();
	});
});
