import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleGetGuestPageMemos } from "./getGuestPageMemos";

const mocks = vi.hoisted(() => ({
	getAuthenticatedClient: vi.fn(),
	getMemoByUrl: vi.fn(),
}));

vi.mock("@web-memo/env", () => ({
	CONFIG: { webUrl: "https://www.webmemo.xyz" },
}));
vi.mock("./supabaseAuth", () => ({
	getAuthenticatedClient: mocks.getAuthenticatedClient,
}));
vi.mock("@web-memo/shared/utils", () => ({
	LocalMemoService: class {
		getMemoByUrl = mocks.getMemoByUrl;
	},
}));

const webSender = {
	url: "https://www.webmemo.xyz/ko/install",
	origin: "https://www.webmemo.xyz",
} as chrome.runtime.MessageSender;

const payload = { url: "https://www.webmemo.xyz/ko/install" };

beforeEach(() => {
	vi.clearAllMocks();
	mocks.getAuthenticatedClient.mockResolvedValue(null);
	mocks.getMemoByUrl.mockResolvedValue({
		data: [
			{
				id: -1,
				memo: "첫 메모",
				created_at: "2026-12-04T10:00:01Z",
				updated_at: "2026-12-04T10:00:02Z",
				url: payload.url,
				category: null,
			},
		],
		error: null,
	});
});

describe("handleGetGuestPageMemos", () => {
	it("로그인 전이면 이 페이지의 기기 메모를 네 필드만 돌려준다", async () => {
		await expect(handleGetGuestPageMemos(payload, webSender)).resolves.toEqual({
			memos: [
				{
					id: -1,
					memo: "첫 메모",
					created_at: "2026-12-04T10:00:01Z",
					updated_at: "2026-12-04T10:00:02Z",
				},
			],
		});
		expect(mocks.getMemoByUrl).toHaveBeenCalledWith(payload.url);
	});

	it("웹 오리진이 아닌 발신자에게는 빈 배열을 돌려주고 조회하지 않는다", async () => {
		await expect(
			handleGetGuestPageMemos(payload, {
				...webSender,
				url: "https://evil.test/",
				origin: "https://evil.test",
			}),
		).resolves.toEqual({ memos: [] });
		expect(mocks.getMemoByUrl).not.toHaveBeenCalled();
	});

	it("로그인 세션이 있으면 빈 배열이다", async () => {
		mocks.getAuthenticatedClient.mockResolvedValue({});

		await expect(handleGetGuestPageMemos(payload, webSender)).resolves.toEqual({
			memos: [],
		});
		expect(mocks.getMemoByUrl).not.toHaveBeenCalled();
	});

	it("세션 확인이 실패하면 빈 배열이다", async () => {
		mocks.getAuthenticatedClient.mockRejectedValue(new Error("auth"));

		await expect(handleGetGuestPageMemos(payload, webSender)).resolves.toEqual({
			memos: [],
		});
	});

	it("조회가 실패해도 빈 배열이다", async () => {
		mocks.getMemoByUrl.mockResolvedValueOnce({ data: null, error: {} });
		await expect(handleGetGuestPageMemos(payload, webSender)).resolves.toEqual({
			memos: [],
		});

		mocks.getMemoByUrl.mockRejectedValueOnce(new Error("storage"));
		await expect(handleGetGuestPageMemos(payload, webSender)).resolves.toEqual({
			memos: [],
		});
	});
});
