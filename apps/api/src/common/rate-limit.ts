/** 호출 한 번의 판정. 막혔으면 `retryAfterMs` 뒤에 다시 시도할 수 있다 */
export interface RateLimitResult {
	allowed: boolean;
	retryAfterMs: number;
}

/** 꽉 찬 맵에서 지난 창을 훑는 최소 간격 */
const SWEEP_INTERVAL_MS = 1000;

interface Window {
	count: number;
	resetAt: number;
}

/**
 * 키(IP 등)별 고정 창 호출 제한. 상태는 이 프로세스의 메모리에만 있다.
 * @description API 서버는 한 대뿐이라 공유 저장소 없이 쓴다(서버를 여러 대로 늘리면 대수만큼 허용량이 늘어난다). 재시작하면 초기화된다.
 * 키가 끝없이 늘지 않도록 `maxKeys`에 닿으면 지난 창부터 지우고(1초에 한 번까지만 훑는다), 그래도 넘치면 가장 오래된 키를 지운다.
 */
export class FixedWindowRateLimiter {
	private readonly windows = new Map<string, Window>();
	/** 꽉 찬 상태에서 지난 창을 훑는(O(키 수)) 일을 이 시각 전에는 다시 하지 않는다. 서로 다른 키가 몰려도 요청마다 전체를 훑지 않게 한다 */
	private nextSweepAt = 0;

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

		// 지난 창이 남아 있던 키는 맵의 앞쪽(오래된 쪽)에 있으므로, 지우고 다시 넣어 순서를 최신으로 옮긴다
		this.windows.delete(key);
		this.makeRoom(now);
		this.windows.set(key, { count: 1, resetAt: now + this.windowMs });

		return { allowed: true, retryAfterMs: 0 };
	}

	private makeRoom(now: number) {
		if (this.windows.size < this.maxKeys) {
			return;
		}

		if (now >= this.nextSweepAt) {
			this.nextSweepAt = now + SWEEP_INTERVAL_MS;

			for (const [key, window] of this.windows) {
				if (window.resetAt <= now) {
					this.windows.delete(key);
				}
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
