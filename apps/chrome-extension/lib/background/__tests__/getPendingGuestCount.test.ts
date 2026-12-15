import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleGetPendingGuestCount } from "../getPendingGuestCount";

const mocks = vi.hoisted(() => ({
	getAuthenticatedClient: vi.fn(),
	claimMemos: vi.fn(async () => 2),
	claimHighlights: vi.fn(async () => 1),
	countPending: vi.fn(async () => 3),
}));

vi.mock("@web-memo/env", () => ({
	CONFIG: { webUrl: "https://www.webmemo.xyz" },
}));
vi.mock("../supabaseAuth", () => ({
	getAuthenticatedClient: mocks.getAuthenticatedClient,
}));
vi.mock("@web-memo/shared/utils", () => ({
	LocalMemoService: class {
		claimForUser = mocks.claimMemos;
	},
	LocalHighlightService: class {
		claimForUser = mocks.claimHighlights;
	},
	countPendingGuestMemos: mocks.countPending,
}));

const webSender = {
	url: "https://www.webmemo.xyz/ko/memos",
	origin: "https://www.webmemo.xyz",
} as chrome.runtime.MessageSender;

const loggedInClient = {
	auth: { getUser: vi.fn(async () => ({ data: { user: { id: "u1" } }, error: null })) },
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.getAuthenticatedClient.mockResolvedValue(loggedInClient);
});

describe("handleGetPendingGuestCount", () => {
	it("기기 항목을 현재 계정에 귀속한 뒤 개수를 돌려준다", async () => {
		await expect(handleGetPendingGuestCount(webSender)).resolves.toEqual({
			count: 3,
		});
		expect(mocks.claimMemos).toHaveBeenCalledWith("u1");
		expect(mocks.claimHighlights).toHaveBeenCalledWith("u1");
		expect(mocks.countPending).toHaveBeenCalledWith("u1", expect.anything());
	});

	it("웹 오리진이 아닌 발신자에게는 0을 돌려주고 아무것도 하지 않는다", async () => {
		await expect(
			handleGetPendingGuestCount({
				...webSender,
				url: "https://evil.test/",
				origin: "https://evil.test",
			}),
		).resolves.toEqual({ count: 0 });
		expect(mocks.claimMemos).not.toHaveBeenCalled();
	});

	it("확장에 세션이 없으면 0이다", async () => {
		mocks.getAuthenticatedClient.mockResolvedValue(null);

		await expect(handleGetPendingGuestCount(webSender)).resolves.toEqual({
			count: 0,
		});
		expect(mocks.claimMemos).not.toHaveBeenCalled();
	});

	it("세션을 확인하지 못하면 0이다", async () => {
		mocks.getAuthenticatedClient.mockResolvedValue({
			auth: { getUser: vi.fn(async () => ({ data: { user: null }, error: { status: 500 } })) },
		});

		await expect(handleGetPendingGuestCount(webSender)).resolves.toEqual({
			count: 0,
		});
	});

	it("저장소가 던져도 0이라 로그아웃을 막지 않는다", async () => {
		mocks.claimMemos.mockRejectedValueOnce(new Error("storage"));

		await expect(handleGetPendingGuestCount(webSender)).resolves.toEqual({
			count: 0,
		});
	});
});
