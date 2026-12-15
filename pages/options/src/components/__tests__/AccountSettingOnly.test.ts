// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AccountSettingOnly from "../AccountSettingOnly";

const mocks = vi.hoisted(() => ({ kind: "remote" as "remote" | "local" }));
vi.mock("@web-memo/shared/hooks", () => ({
	useMemoStoreQuery: () => ({ data: { kind: mocks.kind } }),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	(
		globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
	).IS_REACT_ACT_ENVIRONMENT = true;
	container = document.createElement("div");
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
});

const renderCard = () =>
	act(() =>
		root.render(
			createElement(AccountSettingOnly, null, createElement("p", null, "카드")),
		),
	);

describe("AccountSettingOnly", () => {
	it("로그인해 서버 저장소를 쓰면 계정 설정 카드를 그린다", () => {
		mocks.kind = "remote";
		renderCard();

		expect(container.textContent).toBe("카드");
	});

	it("비로그인(기기 저장소)이면 계정 설정 카드를 그리지 않는다", () => {
		mocks.kind = "local";
		renderCard();

		expect(container.textContent).toBe("");
	});
});
