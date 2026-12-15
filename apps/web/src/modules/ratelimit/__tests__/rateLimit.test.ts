import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	captureException: vi.fn(),
	readServerEnv: vi.fn(),
	RedisCtor: vi.fn(),
	limit: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
	captureException: mocks.captureException,
}));
vi.mock("@src/utils/serverEnv", () => ({
	readServerEnv: mocks.readServerEnv,
}));
vi.mock("@upstash/redis", () => ({
	Redis: mocks.RedisCtor,
}));
vi.mock("@upstash/ratelimit", () => ({
	Ratelimit: class {
		static slidingWindow = vi.fn();
		limit = mocks.limit;
	},
}));

beforeEach(() => {
	vi.resetModules();
	mocks.readServerEnv.mockReset();
	mocks.RedisCtor.mockReset();
	mocks.limit.mockReset();
	mocks.captureException.mockReset();
});

describe("checkOpenAIRateLimit", () => {
	it("UPSTASH URL이 유효하지 않은 값이어도 던지지 않고 레이트 리밋 없이 통과시킨다", async () => {
		mocks.readServerEnv.mockImplementation((name: string) =>
			name === "UPSTASH_REDIS_REST_URL" ? "not-a-valid-url" : "token",
		);
		mocks.RedisCtor.mockImplementation(() => {
			throw new Error(
				'Upstash Redis client was passed an invalid URL. You should pass a URL starting with https. Received: "not-a-valid-url".',
			);
		});

		const { checkOpenAIRateLimit, checkPastMemoRateLimit } = await import(
			"../rateLimit"
		);

		await expect(checkOpenAIRateLimit("1.2.3.4")).resolves.toEqual({
			success: true,
		});
		await expect(checkPastMemoRateLimit("user-1")).resolves.toEqual({
			success: true,
		});
		expect(mocks.RedisCtor).toHaveBeenCalledOnce();
		expect(mocks.captureException).toHaveBeenCalledOnce();
		expect(mocks.limit).not.toHaveBeenCalled();
	});

	it("UPSTASH 환경변수가 모두 없으면 레이트 리밋 없이 통과시킨다", async () => {
		mocks.readServerEnv.mockReturnValue(undefined);

		const { checkOpenAIRateLimit } = await import("../rateLimit");

		await expect(checkOpenAIRateLimit("1.2.3.4")).resolves.toEqual({
			success: true,
		});
		expect(mocks.RedisCtor).not.toHaveBeenCalled();
	});
});

describe("checkPastMemoRateLimit", () => {
	it("정상 설정이면 Redis를 만들어 레이트 리밋을 적용한다", async () => {
		mocks.readServerEnv.mockImplementation((name: string) =>
			name === "UPSTASH_REDIS_REST_URL"
				? "https://example.upstash.io"
				: "token",
		);
		mocks.limit.mockResolvedValue({ success: true });
		const { checkPastMemoRateLimit } = await import("../rateLimit");

		await expect(checkPastMemoRateLimit("user-1")).resolves.toEqual({
			success: true,
		});
		expect(mocks.limit).toHaveBeenCalledWith("user-1");
		expect(mocks.captureException).not.toHaveBeenCalled();
	});
});
