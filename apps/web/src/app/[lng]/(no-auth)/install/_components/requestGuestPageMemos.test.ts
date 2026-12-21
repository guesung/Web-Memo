import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestGuestPageMemos } from "./requestGuestPageMemos";

const mocks = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@web-memo/shared/modules/extension-bridge", () => ({
	bridge: { request: { GET_GUEST_PAGE_MEMOS: mocks.request } },
}));

const url = "https://www.webmemo.xyz/ko/install";
const memo = {
	id: -1,
	memo: "첫 메모",
	created_at: "2026-12-04T10:00:01Z",
	updated_at: "2026-12-04T10:00:01Z",
};

beforeEach(() => {
	vi.useFakeTimers();
	mocks.request.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("requestGuestPageMemos", () => {
	it("확장이 알려 준 기기 메모를 돌려주고 현재 주소를 함께 보낸다", async () => {
		mocks.request.mockResolvedValue({ memos: [memo] });

		await expect(requestGuestPageMemos(url)).resolves.toEqual([memo]);
		expect(mocks.request).toHaveBeenCalledWith({ url });
	});

	it("1초 안에 응답이 없으면 빈 배열이다", async () => {
		mocks.request.mockReturnValue(new Promise(() => {}));

		const result = requestGuestPageMemos(url);
		await vi.advanceTimersByTimeAsync(1_000);

		await expect(result).resolves.toEqual([]);
	});

	it.each([
		["확장 환경이 아니라 빈 응답", undefined],
		["옛 버전의 모양이 다른 응답", { success: false }],
	])("%s이면 빈 배열이다", async (_name, response) => {
		mocks.request.mockResolvedValue(response);

		await expect(requestGuestPageMemos(url)).resolves.toEqual([]);
	});

	it("확장이 없어 전송이 거부되면 빈 배열이다", async () => {
		mocks.request.mockRejectedValue(
			new Error("Could not establish connection"),
		);

		await expect(requestGuestPageMemos(url)).resolves.toEqual([]);
	});
});
