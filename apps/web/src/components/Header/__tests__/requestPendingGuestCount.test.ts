import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestPendingGuestCount } from "../requestPendingGuestCount";

const mocks = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@web-memo/shared/modules/extension-bridge", () => ({
	bridge: { request: { GET_PENDING_GUEST_COUNT: mocks.request } },
}));

beforeEach(() => {
	vi.useFakeTimers();
	mocks.request.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("requestPendingGuestCount", () => {
	it("확장이 알려 준 개수를 돌려준다", async () => {
		mocks.request.mockResolvedValue({ count: 3 });

		await expect(requestPendingGuestCount()).resolves.toBe(3);
	});

	it("1초 안에 응답이 없으면 0이다", async () => {
		mocks.request.mockReturnValue(new Promise(() => {}));

		const result = requestPendingGuestCount();
		await vi.advanceTimersByTimeAsync(1_000);

		await expect(result).resolves.toBe(0);
	});

	it.each([
		["확장 환경이 아니라 빈 응답", undefined],
		["옛 버전의 모양이 다른 응답", { success: false }],
	])("%s이면 0이다", async (_name, response) => {
		mocks.request.mockResolvedValue(response);

		await expect(requestPendingGuestCount()).resolves.toBe(0);
	});

	it("확장이 없어 전송이 거부되면 0이다", async () => {
		mocks.request.mockRejectedValue(
			new Error("Could not establish connection"),
		);

		await expect(requestPendingGuestCount()).resolves.toBe(0);
	});
});
