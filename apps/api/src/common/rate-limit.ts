/** 호출 한 번의 판정. 막혔으면 `retryAfterMs` 뒤에 다시 시도할 수 있다 */
export interface RateLimitResult {
	allowed: boolean;
	retryAfterMs: number;
}

interface Window {
	count: number;
	resetAt: number;
}

/**
 * 키(IP 등)별 고정 창 호출 제한. 상태는 이 프로세스의 메모리에만 있다.
 * @description API 서버는 한 대뿐이라 공유 저장소 없이 쓴다(서버를 여러 대로 늘리면 대수만큼 허용량이 늘어난다). 재시작하면 초기화된다.
 * 키가 끝없이 늘지 않도록 `maxKeys`를 넘기면 지난 창부터 지우고, 그래도 넘치면 가장 오래된 키를 지운다.
 */
export class FixedWindowRateLimiter {
	private readonly windows = new Map<string, Window>();

	constructor(
		private readonly limit: number,
		private readonly windowMs: number,
		private readonly maxKeys = 10_000,
		private readonly now: () => number = Date.now,
	) {}

	/** 이 키의 호출 한 번을 세고 허용 여부를 돌려준다. 막힌 호출은 개수에 더하지 않는다 */
	consume(key: string): RateLimitResult {
		const now = this.now();
		const current = this.windows.get(key);

		if (current && current.resetAt > now) {
			if (current.count >= this.limit) {
				return { allowed: false, retryAfterMs: current.resetAt - now };
			}

			current.count += 1;

			return { allowed: true, retryAfterMs: 0 };
		}

		this.makeRoom(now);
		this.windows.set(key, { count: 1, resetAt: now + this.windowMs });

		return { allowed: true, retryAfterMs: 0 };
	}

	private makeRoom(now: number) {
		if (this.windows.size < this.maxKeys) {
			return;
		}

		for (const [key, window] of this.windows) {
			if (window.resetAt <= now) {
				this.windows.delete(key);
			}
		}

		while (this.windows.size >= this.maxKeys) {
			const oldest = this.windows.keys().next();

			if (oldest.done) {
				break;
			}

			this.windows.delete(oldest.value);
		}
	}
}
