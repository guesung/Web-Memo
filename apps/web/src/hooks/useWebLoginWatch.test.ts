// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useWebLoginWatch, {
	useWebLoginStatus,
	WEB_LOGIN_POLL_MS,
} from "./useWebLoginWatch";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@web-memo/shared/utils/web", () => ({
	getSupabaseClient: () => ({ auth: { getSession: mocks.getSession } }),
}));

const SESSION = { data: { session: { user: { id: "u" } } } };
const NO_SESSION = { data: { session: null } };

const renderWatch = async () => {
	let isLoggedIn = false;
	const Probe = () => {
		isLoggedIn = useWebLoginWatch();
		return null;
	};
	const root = createRoot(document.createElement("div"));
	await act(async () => root.render(createElement(Probe)));
	return {
		isLoggedIn: () => isLoggedIn,
		unmount: () => act(() => root.unmount()),
	};
};

beforeEach(() => {
	vi.useFakeTimers();
	(
		globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
	).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
	vi.useRealTimers();
	vi.clearAllMocks();
});

describe("이 탭 밖에서 끝난 로그인 감지", () => {
	it("처음부터 세션이 있으면 바로 로그인으로 본다", async () => {
		mocks.getSession.mockResolvedValue(SESSION);
		const { isLoggedIn, unmount } = await renderWatch();

		expect(isLoggedIn()).toBe(true);
		await unmount();
	});

	it("다른 창에서 세션이 생기면 다음 확인 때 로그인으로 바꾸고 확인을 멈춘다", async () => {
		mocks.getSession.mockResolvedValue(NO_SESSION);
		const { isLoggedIn, unmount } = await renderWatch();
		expect(isLoggedIn()).toBe(false);

		mocks.getSession.mockResolvedValue(SESSION);
		await act(async () => vi.advanceTimersByTimeAsync(WEB_LOGIN_POLL_MS));
		expect(isLoggedIn()).toBe(true);

		const callCount = mocks.getSession.mock.calls.length;
		await act(async () => vi.advanceTimersByTimeAsync(WEB_LOGIN_POLL_MS * 3));
		expect(mocks.getSession).toHaveBeenCalledTimes(callCount);
		await unmount();
	});

	it("세션을 읽다 실패해도 다음 주기에 다시 확인한다", async () => {
		mocks.getSession.mockRejectedValueOnce(new Error("lock"));
		mocks.getSession.mockResolvedValue(SESSION);
		const { isLoggedIn, unmount } = await renderWatch();
		expect(isLoggedIn()).toBe(false);

		await act(async () => vi.advanceTimersByTimeAsync(WEB_LOGIN_POLL_MS));
		expect(isLoggedIn()).toBe(true);
		await unmount();
	});
});

describe("로그인 여부 확인 상태", () => {
	const renderStatus = async () => {
		let status = { isLoggedIn: false, isChecked: false };
		const Probe = () => {
			status = useWebLoginStatus();
			return null;
		};
		const root = createRoot(document.createElement("div"));
		await act(async () => root.render(createElement(Probe)));
		return { status: () => status, unmount: () => act(() => root.unmount()) };
	};

	it("세션이 없다고 확인되면 로그인 전으로 확정한다", async () => {
		mocks.getSession.mockResolvedValue(NO_SESSION);
		const { status, unmount } = await renderStatus();

		expect(status()).toEqual({ isLoggedIn: false, isChecked: true });
		await unmount();
	});

	it("세션을 읽지 못하는 동안은 확인되지 않은 상태다", async () => {
		mocks.getSession.mockRejectedValue(new Error("lock"));
		const { status, unmount } = await renderStatus();

		expect(status()).toEqual({ isLoggedIn: false, isChecked: false });
		await unmount();
	});
});
