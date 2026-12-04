import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	captureException: vi.fn(),
	redisConstructor: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
	captureException: mocks.captureException,
}));

vi.mock("@upstash/redis", () => ({
	Redis: class {
		constructor(config: { url: string; token: string }) {
			mocks.redisConstructor(config);

			if (!config.url.startsWith("https://")) {
				throw new Error(
					`Upstash Redis client was passed an invalid URL. You should pass a URL starting with https. Received: "${config.url}".`,
				);
			}
		}
	},
}));

vi.mock("@upstash/ratelimit", () => ({
	Ratelimit: class {
		static slidingWindow = vi.fn();
		limit = vi.fn().mockResolvedValue({ success: true, reset: Date.now() });
	},
}));

beforeEach(() => {
	vi.resetModules();
	mocks.captureException.mockReset();
	mocks.redisConstructor.mockReset();
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("checkPastMemoRateLimit", () => {
	it("UPSTASH_REDIS_REST_URL이 https로 시작하지 않으면 레이트 리밋을 끄고 통과시킨다", async () => {
		vi.stubEnv("UPSTASH_REDIS_REST_URL", "not-a-valid-url");
		vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
		const { checkPastMemoRateLimit } = await import("./rateLimit");

		const first = await checkPastMemoRateLimit("user-1");
		const second = await checkPastMemoRateLimit("user-1");

		expect(first).toEqual({ success: true });
		expect(second).toEqual({ success: true });
		// 생성자가 던진 오류는 보고하되, 결과를 캐시해 요청마다 다시 Redis를 만들고 던지지 않는다.
		expect(mocks.redisConstructor).toHaveBeenCalledOnce();
		expect(mocks.captureException).toHaveBeenCalledOnce();
	});

	it("정상 URL이면 평소처럼 Redis를 만들어 레이트 리밋을 적용한다", async () => {
		vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
		vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
		const { checkPastMemoRateLimit } = await import("./rateLimit");

		const result = await checkPastMemoRateLimit("user-1");

		expect(result).toEqual({ success: true });
		expect(mocks.redisConstructor).toHaveBeenCalledOnce();
		expect(mocks.captureException).not.toHaveBeenCalled();
	});
});
