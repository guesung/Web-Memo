// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useWebLoginWatch, { WEB_LOGIN_POLL_MS } from "../useWebLoginWatch";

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
