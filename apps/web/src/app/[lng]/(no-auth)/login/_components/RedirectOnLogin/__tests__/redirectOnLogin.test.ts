// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RedirectOnLogin from "..";

const mocks = vi.hoisted(() => ({
	isLoggedIn: false,
	replace: vi.fn(),
}));

vi.mock("@src/hooks", () => ({
	useWebLoginWatch: () => mocks.isLoggedIn,
}));
vi.mock("next/navigation", () => ({
	useRouter: () => ({ replace: mocks.replace }),
}));

beforeEach(() => {
	(
		globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
	).IS_REACT_ACT_ENVIRONMENT = true;
	mocks.isLoggedIn = false;
});

afterEach(() => {
	vi.clearAllMocks();
});

describe("열린 로그인 화면의 로그인 완료 이동", () => {
	it("세션이 없으면 이동하지 않고, 로그인 후 안전한 next를 한 번 사용한다", async () => {
		const root = createRoot(document.createElement("div"));
		const props = { lng: "ko" as const, nextPath: "/ko/memos?id=123" };

		await act(async () => root.render(createElement(RedirectOnLogin, props)));
		expect(mocks.replace).not.toHaveBeenCalled();

		mocks.isLoggedIn = true;
		await act(async () => root.render(createElement(RedirectOnLogin, props)));
		await act(async () => root.render(createElement(RedirectOnLogin, props)));
		expect(mocks.replace).toHaveBeenCalledTimes(1);
		expect(mocks.replace).toHaveBeenCalledWith("/ko/memos?id=123");
		await act(async () => root.unmount());
	});

	it("next가 없으면 현재 언어의 메모 목록으로 이동한다", async () => {
		mocks.isLoggedIn = true;
		const root = createRoot(document.createElement("div"));
		await act(async () =>
			root.render(
				createElement(RedirectOnLogin, { lng: "en", nextPath: null }),
			),
		);

		expect(mocks.replace).toHaveBeenCalledTimes(1);
		expect(mocks.replace).toHaveBeenCalledWith("/en/memos");
		await act(async () => root.unmount());
	});
});
