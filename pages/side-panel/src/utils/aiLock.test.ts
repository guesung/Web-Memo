import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	clearAiLock,
	getAiLock,
	isAiLockedReason,
	setAiLock,
	shouldReleaseAiLock,
	subscribeAiLock,
} from "./aiLock";

const NOW = Date.parse("2026-12-10T00:00:00+09:00");

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	clearAiLock();
	vi.useRealTimers();
});

describe("isAiLockedReason", () => {
	it("잠금 사유만 true이고 일시 실패·로그인은 false다", () => {
		expect(isAiLockedReason("trialExhausted")).toBe(true);
		expect(isAiLockedReason("paymentRequired")).toBe(true);
		expect(isAiLockedReason("exhausted")).toBe(true);
		expect(isAiLockedReason("busy")).toBe(false);
		expect(isAiLockedReason("unavailable")).toBe(false);
		expect(isAiLockedReason("unauthenticated")).toBe(false);
		expect(isAiLockedReason(null)).toBe(false);
	});
});

describe("shouldReleaseAiLock", () => {
	const lock = {
		reason: "trialExhausted",
		resetAt: "2027-01-01T00:00:00+09:00",
		lockedAt: NOW,
	} as const;

	it("잠근 뒤에 조회한 구독 상태가 AI 사용 가능이면 푼다", () => {
		expect(
			shouldReleaseAiLock({
				lock,
				now: NOW + 1000,
				subscription: { aiAvailable: true },
				subscriptionUpdatedAt: NOW + 500,
			}),
		).toBe(true);
	});

	it("잠그기 전에 받아 둔 조회 결과로는 풀지 않는다", () => {
		expect(
			shouldReleaseAiLock({
				lock,
				now: NOW + 1000,
				subscription: { aiAvailable: true },
				subscriptionUpdatedAt: NOW - 1,
			}),
		).toBe(false);
	});

	it("조회 실패나 사용 불가 상태면 유지한다", () => {
		expect(
			shouldReleaseAiLock({
				lock,
				now: NOW + 1000,
				subscription: undefined,
				subscriptionUpdatedAt: NOW + 500,
			}),
		).toBe(false);
		expect(
			shouldReleaseAiLock({
				lock,
				now: NOW + 1000,
				subscription: { aiAvailable: false },
				subscriptionUpdatedAt: NOW + 500,
			}),
		).toBe(false);
	});

	it("초기화 시각이 지났으면 조회 없이도 푼다", () => {
		expect(
			shouldReleaseAiLock({
				lock,
				now: Date.parse("2027-01-01T00:00:00+09:00"),
				subscription: undefined,
				subscriptionUpdatedAt: 0,
			}),
		).toBe(true);
	});
});

describe("AI 잠금 저장소", () => {
	it("잠그면 구독자에게 알리고 해제하면 비운다", () => {
		const listener = vi.fn();
		const unsubscribe = subscribeAiLock(listener);

		setAiLock("exhausted", "2027-01-04T00:00:00+09:00");
		expect(getAiLock()).toEqual({
			reason: "exhausted",
			resetAt: "2027-01-04T00:00:00+09:00",
			lockedAt: NOW,
		});
		expect(listener).toHaveBeenCalledTimes(1);

		clearAiLock();
		expect(getAiLock()).toBeNull();
		expect(listener).toHaveBeenCalledTimes(2);
		unsubscribe();
	});

	it("초기화 시각이 되면 스스로 풀린다", () => {
		setAiLock("trialExhausted", "2026-12-10T00:00:10+09:00");
		vi.advanceTimersByTime(9_999);
		expect(getAiLock()).not.toBeNull();
		vi.advanceTimersByTime(1);
		expect(getAiLock()).toBeNull();
	});

	it("초기화 시각이 없으면 해제 전까지 유지한다", () => {
		setAiLock("paymentRequired", undefined);
		vi.advanceTimersByTime(86_400_000);
		expect(getAiLock()?.reason).toBe("paymentRequired");
	});
});
