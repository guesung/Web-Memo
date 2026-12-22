import { FixedWindowRateLimiter } from "./rate-limit.js";

describe("FixedWindowRateLimiter", () => {
	let now = 1_000;
	const clock = () => now;

	beforeEach(() => {
		now = 1_000;
	});

	it("한도까지 허용하고 넘으면 남은 시간과 함께 막는다", () => {
		const limiter = new FixedWindowRateLimiter(2, 60_000, 100, clock);

		expect(limiter.consume("ip").allowed).toBe(true);
		expect(limiter.consume("ip").allowed).toBe(true);

		now += 10_000;

		expect(limiter.consume("ip")).toEqual({
			allowed: false,
			retryAfterMs: 50_000,
		});
	});

	it("막힌 호출은 창을 늘리지 않고, 창이 지나면 다시 허용한다", () => {
		const limiter = new FixedWindowRateLimiter(1, 60_000, 100, clock);

		limiter.consume("ip");
		now += 59_999;
		expect(limiter.consume("ip").allowed).toBe(false);

		now += 1;
		expect(limiter.consume("ip").allowed).toBe(true);
	});

	it("키마다 따로 센다", () => {
		const limiter = new FixedWindowRateLimiter(1, 60_000, 100, clock);

		expect(limiter.consume("a").allowed).toBe(true);
		expect(limiter.consume("b").allowed).toBe(true);
		expect(limiter.consume("a").allowed).toBe(false);
	});

	it("키가 상한에 닿으면 지난 창을 먼저 지워 살아 있는 키의 제한을 유지한다", () => {
		const limiter = new FixedWindowRateLimiter(1, 60_000, 2, clock);

		limiter.consume("old");
		now += 30_000;
		limiter.consume("mid");
		now += 31_000; // old의 창은 지났고 mid는 남아 있다

		limiter.consume("new"); // old를 지워 자리를 만든다

		expect(limiter.consume("mid").allowed).toBe(false);
		expect(limiter.consume("new").allowed).toBe(false);
	});

	it("상한이 작아도 창이 아직 남은 키가 꽉 차면 오래된 키를 밀어내고 메모리를 넘기지 않는다", () => {
		const limiter = new FixedWindowRateLimiter(1, 60_000, 2, clock);

		limiter.consume("a");
		limiter.consume("b");
		limiter.consume("c"); // a가 밀려난다

		expect(limiter.consume("b").allowed).toBe(false);
		expect(limiter.consume("c").allowed).toBe(false);
	});
});
