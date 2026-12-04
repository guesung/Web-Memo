// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useGuide from "./useGuide";

const mocks = vi.hoisted(() => ({
	manifest: { name: "Web Memo" } as
		| chrome.runtime.Manifest
		| "NOT_INSTALLED"
		| null,
	config: null as import("driver.js").Config | null,
	active: false,
	highlightReady: false,
	index: 0,
	trackEvent: vi.fn(),
	toast: vi.fn(),
	getSidePanelOpen: vi.fn(),
	moveTo: vi.fn(),
	destroyTour: () => {},
}));

vi.mock("@src/hooks", () => ({
	useGetExtensionManifest: () => mocks.manifest,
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
vi.mock("../i18n/util.client", () => ({
	default: () => ({ t: (key: string) => key }),
}));
vi.mock("driver.js", () => ({
	driver: (config: import("driver.js").Config) => {
		mocks.config = config;
		const driverObj = {
			isActive: () => mocks.active,
			getActiveIndex: () => (mocks.active ? mocks.index : undefined),
			drive: () => {
				mocks.active = true;
				mocks.highlightReady = false;
				mocks.index = 0;
			},
			moveTo: (index: number) => {
				mocks.index = index;
				mocks.moveTo(index);
			},
			destroy: (allowOnDestroyStarted = true) => {
				if (!mocks.active) return;
				if (allowOnDestroyStarted && config.onDestroyStarted) {
					config.onDestroyStarted(
						undefined,
						config.steps?.[mocks.index] ?? {},
						{
							config,
							state: {},
							driver: driverObj as import("driver.js").Driver,
						},
					);
					return;
				}
				mocks.active = false;
				if (mocks.highlightReady) {
					config.onDestroyed?.(undefined, config.steps?.[mocks.index] ?? {}, {
						config,
						state: {},
						driver: driverObj as import("driver.js").Driver,
					});
				}
			},
		};
		mocks.destroyTour = driverObj.destroy;
		return driverObj;
	},
}));

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	localStorage.clear();
	mocks.manifest = { name: "Web Memo" } as chrome.runtime.Manifest;
	mocks.config = null;
	mocks.active = false;
	mocks.highlightReady = false;
	mocks.index = 0;
	mocks.destroyTour = () => {};
});

afterEach(() => {
	vi.useRealTimers();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("선택형 가이드", () => {
	it("기존 완료 사용자는 선택 화면과 driver를 다시 보지 않는다", async () => {
		localStorage.setItem("guide", "true");
		const hook = await renderGuide();
		expect(hook.result().isChoiceVisible).toBe(false);
		expect(mocks.config).toBeNull();
		await hook.unmount();
		expect(mocks.trackEvent).not.toHaveBeenCalled();
	});

	it("마지막 단계까지 진행한 경우에만 완료 이벤트를 한 번 보낸다", async () => {
		const hook = await renderGuide();
		await act(async () => hook.result().startGuide());
		expect(mocks.trackEvent).toHaveBeenCalledWith({
			name: "guide_choice",
			params: { action: "start" },
		});
		await act(async () =>
			mocks.config?.onNextClick?.(undefined, {}, hookOptions()),
		);
		await act(async () =>
			mocks.config?.onNextClick?.(undefined, {}, hookOptions()),
		);
		expect(localStorage.getItem("guide")).toBe("true");
		expect(localStorage.getItem("guideDismissed")).toBeNull();
		expect(mocks.trackEvent).toHaveBeenCalledTimes(2);
		expect(mocks.trackEvent).toHaveBeenCalledWith({ name: "guide_finish" });
		expect(mocks.trackEvent).not.toHaveBeenCalledWith({
			name: "guide_exit",
			params: { step_name: "save" },
		});
		expect(mocks.toast).toHaveBeenCalledTimes(1);
		await hook.unmount();
	});

	it("건너뛰기는 선택과 거절을 한 번씩 기록하고 driver를 만들지 않는다", async () => {
		const hook = await renderGuide();
		await act(async () => hook.result().skipGuide());
		expect(mocks.trackEvent).toHaveBeenCalledTimes(1);
		expect(mocks.trackEvent).toHaveBeenCalledWith({
			name: "guide_choice",
			params: { action: "skip" },
		});
		expect(mocks.config).toBeNull();
		expect(localStorage.getItem("guideDismissed")).toBe("true");
		expect(localStorage.getItem("guide")).toBeNull();
		await hook.unmount();
	});

	it("그만 보기로 종료하면 마지막으로 표시한 단계를 기록한다", async () => {
		const hook = await renderGuide();
		await act(async () => hook.result().startGuide());
		await act(async () =>
			mocks.config?.onNextClick?.(undefined, {}, hookOptions()),
		);
		await act(async () =>
			mocks.config?.onHighlighted?.(
				undefined,
				{},
				{
					...hookOptions(),
					state: { activeIndex: 1 },
				},
			),
		);
		mocks.highlightReady = true;
		const renderedPopover = popover();
		await act(async () =>
			mocks.config?.steps?.[1]?.popover?.onPopoverRender?.(
				renderedPopover,
				hookOptions(),
			),
		);
		await act(async () =>
			renderedPopover.footerButtons.querySelector("button")?.click(),
		);
		expect(mocks.trackEvent).toHaveBeenCalledWith({
			name: "guide_exit",
			params: { step_name: "save" },
		});
		expect(mocks.trackEvent).toHaveBeenCalledTimes(3);
		expect(mocks.trackEvent).not.toHaveBeenCalledWith({
			name: "guide_finish",
		});
		expect(mocks.toast).not.toHaveBeenCalled();
		await hook.unmount();
	});

	it("첫 하이라이트가 끝나기 전에 종료해도 거절을 기록한다", async () => {
		const hook = await renderGuide();
		await act(async () => hook.result().startGuide());
		const renderedPopover = popover();
		await act(async () =>
			mocks.config?.steps?.[0]?.popover?.onPopoverRender?.(
				renderedPopover,
				hookOptions(),
			),
		);
		await act(async () =>
			renderedPopover.footerButtons.querySelector("button")?.click(),
		);
		expect(mocks.active).toBe(false);
		expect(localStorage.getItem("guideDismissed")).toBe("true");
		expect(localStorage.getItem("guide")).toBeNull();
		expect(mocks.trackEvent).toHaveBeenCalledWith({
			name: "guide_exit",
			params: { step_name: "welcome" },
		});
		await hook.unmount();
	});

	it.each(["exit", "unmount"])(
		"%s 뒤 늦게 온 패널 응답은 다음 단계로 이동하지 않는다",
		async (closure) => {
			vi.useFakeTimers();
			let resolvePanel: (value: boolean) => void = () => {};
			mocks.getSidePanelOpen.mockImplementation(
				() =>
					new Promise<boolean>((resolve) => {
						resolvePanel = resolve;
					}),
			);
			const hook = await renderGuide();
			await act(async () => hook.result().startGuide());
			await act(async () => {
				mocks.config?.steps?.[0]?.popover?.onPopoverRender?.(
					popover(),
					hookOptions(),
				);
				vi.advanceTimersByTime(500);
			});
			expect(mocks.getSidePanelOpen).toHaveBeenCalledTimes(1);
			if (closure === "exit") {
				await act(async () => mocks.destroyTour());
				expect(localStorage.getItem("guideDismissed")).toBe("true");
				expect(mocks.trackEvent).toHaveBeenCalledTimes(2);
				expect(mocks.trackEvent).toHaveBeenCalledWith({
					name: "guide_exit",
					params: { step_name: "welcome" },
				});
			} else {
				await hook.unmount();
				expect(localStorage.getItem("guideDismissed")).toBeNull();
				expect(mocks.trackEvent).toHaveBeenCalledTimes(1);
				expect(mocks.trackEvent).not.toHaveBeenCalledWith({
					name: "guide_exit",
					params: { step_name: "welcome" },
				});
			}
			await act(async () => resolvePanel(true));
			expect(mocks.moveTo).not.toHaveBeenCalled();
			expect(mocks.trackEvent).not.toHaveBeenCalledWith({
				name: "guide_finish",
			});
			if (closure === "exit") await hook.unmount();
		},
	);
});

async function renderGuide() {
	let latest: ReturnType<typeof useGuide>;
	function Hook() {
		latest = useGuide({ lng: "en" });
		return null;
	}
	const root = createRoot(document.createElement("div"));
	await act(async () => root.render(createElement(Hook)));
	return {
		result: () => latest,
		unmount: async () => act(async () => root.unmount()),
	};
}

function hookOptions() {
	return {
		config: mocks.config ?? {},
		state: {},
		driver: {} as import("driver.js").Driver,
	};
}

function popover() {
	return {
		wrapper: document.createElement("div"),
		arrow: document.createElement("div"),
		title: document.createElement("div"),
		description: document.createElement("div"),
		footer: document.createElement("div"),
		progress: document.createElement("div"),
		previousButton: document.createElement("button"),
		nextButton: document.createElement("button"),
		closeButton: document.createElement("button"),
		footerButtons: document.createElement("div"),
	} satisfies import("driver.js").PopoverDOM;
}
