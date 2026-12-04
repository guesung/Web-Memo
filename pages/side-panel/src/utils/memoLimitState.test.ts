import { describe, expect, it } from "vitest";
import {
	getRemainingMemoCount,
	hasMemoLimitRoom,
	shouldReleaseMemoLimit,
} from "./memoLimitState";

describe("getRemainingMemoCount", () => {
	it("45개 미만이면 안내하지 않는다", () => {
		expect(getRemainingMemoCount({ memoCount: 44, memoLimit: 50 })).toBeNull();
	});

	it("45개부터 한도까지 남은 개수를 알린다", () => {
		expect(getRemainingMemoCount({ memoCount: 45, memoLimit: 50 })).toBe(5);
		expect(getRemainingMemoCount({ memoCount: 49, memoLimit: 50 })).toBe(1);
	});

	it("한도에 닿았거나 넘었으면 남은 개수 대신 한도 안내가 맡는다", () => {
		expect(getRemainingMemoCount({ memoCount: 50, memoLimit: 50 })).toBeNull();
		expect(getRemainingMemoCount({ memoCount: 61, memoLimit: 50 })).toBeNull();
	});

	it("한도가 없는 계정과 조회 실패에는 안내하지 않는다", () => {
		expect(
			getRemainingMemoCount({ memoCount: 80, memoLimit: null }),
		).toBeNull();
		expect(getRemainingMemoCount(undefined)).toBeNull();
	});
});

describe("hasMemoLimitRoom", () => {
	it("한도 전이거나 한도가 없으면 저장할 여유가 있다", () => {
		expect(hasMemoLimitRoom({ memoCount: 49, memoLimit: 50 })).toBe(true);
		expect(hasMemoLimitRoom({ memoCount: 500, memoLimit: null })).toBe(true);
	});

	it("한도에 닿았거나 조회하지 못했으면 여유를 단정하지 않는다", () => {
		expect(hasMemoLimitRoom({ memoCount: 50, memoLimit: 50 })).toBe(false);
		expect(hasMemoLimitRoom(undefined)).toBe(false);
	});
});

describe("shouldReleaseMemoLimit", () => {
	const roomy = { memoCount: 10, memoLimit: 50 };

	it("거절 뒤에 새로 조회한 결과가 여유를 말하면 푼다", () => {
		expect(
			shouldReleaseMemoLimit({
				limitedAt: 1000,
				subscription: roomy,
				subscriptionUpdatedAt: 2000,
			}),
		).toBe(true);
	});

	it("거절 전에 받아 둔 조회 결과로는 풀지 않는다", () => {
		expect(
			shouldReleaseMemoLimit({
				limitedAt: 1000,
				subscription: roomy,
				subscriptionUpdatedAt: 999,
			}),
		).toBe(false);
	});

	it("여전히 가득 찼거나 조회 실패면 유지한다", () => {
		expect(
			shouldReleaseMemoLimit({
				limitedAt: 1000,
				subscription: { memoCount: 50, memoLimit: 50 },
				subscriptionUpdatedAt: 2000,
			}),
		).toBe(false);
		expect(
			shouldReleaseMemoLimit({
				limitedAt: 1000,
				subscription: undefined,
				subscriptionUpdatedAt: 2000,
			}),
		).toBe(false);
	});

	it("한도로 보류 중이 아니면 풀 것이 없다", () => {
		expect(
			shouldReleaseMemoLimit({
				limitedAt: null,
				subscription: roomy,
				subscriptionUpdatedAt: 2000,
			}),
		).toBe(false);
	});
});
