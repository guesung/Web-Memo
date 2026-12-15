// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useGuide from "../useGuide";

const mocks = vi.hoisted(() => ({
	trackEvent: vi.fn(),
	toast: vi.fn(),
	getSidePanelOpen: vi.fn().mockResolvedValue(false),
}));

vi.mock("@src/hooks", () => ({
	useGetExtensionManifest: () => ({ name: "Web Memo" }),
}));
vi.mock("@web-memo/shared/modules/analytics", () => ({
	analytics: { trackEvent: mocks.trackEvent },
}));
vi.mock("@web-memo/shared/modules/extension-bridge", () => ({
	bridge: { request: { GET_SIDE_PANEL_OPEN: mocks.getSidePanelOpen } },
}));
vi.mock("@web-memo/shared/modules/local-storage", () => ({
	checkLocalStorageTrue: (key: string) => localStorage.getItem(key) === "true",
	setLocalStorageTrue: (key: string) => localStorage.setItem(key, "true"),
}));
vi.mock("@web-memo/shared/utils", () => ({ isMac: () => false }));
vi.mock("@web-memo/ui", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("../../i18n/util.client", () => ({
	default: () => ({ t: (key: string) => key }),
}));

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	localStorage.clear();
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
	vi.clearAllMocks();
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

describe("실제 driver.js 가이드 종료", () => {
	it("첫 프레임 전에 그만 보기를 눌러도 거절을 한 번 기록한다", async () => {
		const hook = await renderGuide();
		await act(async () => hook.result().startGuide());
		await act(async () => exitButton().click());

		expect(localStorage.getItem("guideDismissed")).toBe("true");
		expect(localStorage.getItem("guide")).toBeNull();
		expect(document.querySelector("#driver-popover-content")).toBeNull();
		expectEvents("welcome");
		await hook.unmount();
	});

	it("저장 단계에서 그만 보기를 누르면 마지막 표시 단계를 기록한다", async () => {
		const hook = await renderGuide();
		await act(async () => hook.result().startGuide());
		await advanceToSave();
		await act(async () => exitButton().click());

		expect(localStorage.getItem("guideDismissed")).toBe("true");
		expectEvents("save");
		await hook.unmount();
	});

	it.each(["close", "Escape"])(
		"%s로 닫아도 거절을 기록한다",
		async (method) => {
			const hook = await renderGuide();
			await act(async () => hook.result().startGuide());
			await act(async () => {
				if (method === "close") {
					document
						.querySelector<HTMLButtonElement>(".driver-popover-close-btn")
						?.click();
				} else {
					window.dispatchEvent(
						new KeyboardEvent("keyup", { key: "Escape", bubbles: true }),
					);
				}
			});

			expect(localStorage.getItem("guideDismissed")).toBe("true");
			expect(localStorage.getItem("guide")).toBeNull();
			expectEvents("welcome");
			await hook.unmount();
		},
	);

	it("마지막 단계까지 진행해야 완료를 한 번 기록한다", async () => {
		localStorage.setItem("installGuideVisited", "1");
		const hook = await renderGuide();
		await act(async () => hook.result().startGuide());
		await advanceToSave();
		await act(async () => nextButton().click());

		expect(localStorage.getItem("guide")).toBe("true");
		expect(localStorage.getItem("guideDismissed")).toBeNull();
		expect(
			mocks.trackEvent.mock.calls.filter(
				([event]) => event.name === "guide_finish",
			),
		).toHaveLength(1);
		expect(
			mocks.trackEvent.mock.calls.filter(
				([event]) => event.name === "guide_exit",
			),
		).toHaveLength(0);
		expect(mocks.toast).toHaveBeenCalledTimes(1);
		await hook.unmount();
	});

	it("화면을 떠나는 정리는 완료나 거절을 기록하지 않는다", async () => {
		const hook = await renderGuide();
		await act(async () => hook.result().startGuide());
		await hook.unmount();

		expect(localStorage.getItem("guide")).toBeNull();
		expect(localStorage.getItem("guideDismissed")).toBeNull();
		expect(
			mocks.trackEvent.mock.calls.filter(
				([event]) =>
					event.name === "guide_finish" || event.name === "guide_exit",
			),
		).toHaveLength(0);
		expect(document.querySelector("#driver-popover-content")).toBeNull();
	});
});

async function renderGuide() {
	let latest: ReturnType<typeof useGuide>;
	function Hook() {
		latest = useGuide({ lng: "en" });
		return null;
	}
	const container = document.createElement("div");
	document.body.appendChild(container);
	const root = createRoot(container);
	await act(async () => root.render(createElement(Hook)));
	return {
		result: () => latest,
		unmount: async () => act(async () => root.unmount()),
	};
}

function exitButton() {
	const button = Array.from(
		document.querySelectorAll<HTMLButtonElement>(
			"#driver-popover-content button",
		),
	).find((candidate) => candidate.textContent === "guide.exit");
	if (!button) throw new Error("Exit button was not rendered");
	return button;
}

function nextButton() {
	const button = document.querySelector<HTMLButtonElement>(
		".driver-popover-next-btn",
	);
	if (!button) throw new Error("Next button was not rendered");
	return button;
}

async function advanceToSave() {
	await act(async () => nextButton().click());
	await vi.waitFor(() =>
		expect(mocks.trackEvent).toHaveBeenCalledWith({
			name: "guide_step",
			params: { step_name: "save" },
		}),
	);
}

function expectEvents(stepName: string) {
	expect(
		mocks.trackEvent.mock.calls.filter(
			([event]) => event.name === "guide_exit",
		),
	).toEqual([[{ name: "guide_exit", params: { step_name: stepName } }]]);
	expect(
		mocks.trackEvent.mock.calls.filter(
			([event]) => event.name === "guide_finish",
		),
	).toHaveLength(0);
	expect(mocks.toast).not.toHaveBeenCalled();
}
