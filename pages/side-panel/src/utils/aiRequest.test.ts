import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiRequestError, requestAi } from "./aiRequest";

vi.mock("@web-memo/env", () => ({
	CONFIG: { webUrl: "https://web.example.com" },
}));
vi.mock("@web-memo/shared/utils/extension", () => ({
	getSupabaseClient: vi.fn(),
	SupabaseSessionRequiredError: class extends Error {},
}));

const clientWith = (token: string | null) =>
	({
		auth: {
			getSession: async () => ({
				data: { session: token ? { access_token: token } : null },
				error: null,
			}),
		},
	}) as never;

const fetchMock = vi.fn();

beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe("requestAi", () => {
	it("access token을 Bearer로 붙여 AI 라우트를 부른다", async () => {
		fetchMock.mockResolvedValue(new Response("{}"));

		await requestAi({
			path: "/chat",
			body: { a: 1 },
			supabaseClient: clientWith("tok"),
		});

		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("https://web.example.com/api/openai/chat");
		expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tok");
		expect(init.body).toBe(JSON.stringify({ a: 1 }));
	});

	it("세션이 없으면 요청을 보내지 않고 로그인 필요로 던진다", async () => {
		const error = await requestAi({
			path: "",
			body: {},
			supabaseClient: clientWith(null),
		}).catch((e) => e);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(error).toBeInstanceOf(AiRequestError);
		expect(error.reason).toBe("unauthenticated");
	});

	it.each([
		[
			403,
			{ code: "PAYMENT_REQUIRED", reason: "trial_exhausted" },
			"trialExhausted",
		],
		[403, { code: "PAYMENT_REQUIRED" }, "paymentRequired"],
		[
			429,
			{ code: "AI_QUOTA", resetAt: "2027-01-01T00:00:00+09:00" },
			"exhausted",
		],
		[429, { code: "AI_BUSY" }, "busy"],
		[503, { code: "AI_UNAVAILABLE" }, "unavailable"],
		[500, {}, null],
	])("%s 응답 %j는 잠금 사유 %s로 바뀐다", async (status, body, reason) => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

		const error = await requestAi({
			path: "",
			body: {},
			supabaseClient: clientWith("tok"),
		}).catch((e) => e);

		expect(error).toBeInstanceOf(AiRequestError);
		expect(error.status).toBe(status);
		expect(error.reason).toBe(reason);
	});
});
