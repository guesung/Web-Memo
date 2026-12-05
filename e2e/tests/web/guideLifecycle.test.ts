import type { Page } from "@playwright/test";
import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { gotoSafely } from "../lib";
import {
	createMockMemo,
	MockSupabaseStore,
	resetMockIds,
	setupSupabaseMocks,
} from "../lib/mocks";

type GuideStorage = {
	completed: string | null;
	dismissed: string | null;
	installVisited: string | null;
};

async function stubInstalledExtension(
	page: Page,
	initialStorage: {
		completed?: boolean;
		dismissed?: boolean;
		installVisited?: boolean;
	} = {},
) {
	await page.addInitScript((initial) => {
		if (!sessionStorage.getItem("guideLifecycleInitialized")) {
			localStorage.removeItem("guide");
			localStorage.removeItem("guideDismissed");
			localStorage.removeItem("installGuideVisited");
			if (initial.completed) localStorage.setItem("guide", "true");
			if (initial.dismissed) localStorage.setItem("guideDismissed", "true");
			if (initial.installVisited)
				localStorage.setItem("installGuideVisited", "1");
			sessionStorage.setItem("guideLifecycleInitialized", "true");
		}

		const writes: string[] = [];
		(window as Window & { __guideWrites?: string[] }).__guideWrites = writes;
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (this === localStorage && key === "guide") writes.push(value);
			return setItem.call(this, key, value);
		};

		const requests: string[] = [];
		(window as Window & { __guideRequests?: string[] }).__guideRequests =
			requests;
		(window as unknown as { chrome: unknown }).chrome = {
			runtime: {
				sendMessage: async (
					_extensionId: string,
					message: { type: string },
				) => {
					requests.push(message.type);
					if (message.type === "GET_EXTENSION_MANIFEST") {
						return { name: "Web Memo", version: "1.0", manifest_version: 3 };
					}
					if (message.type === "GET_SIDE_PANEL_OPEN") return false;
					return undefined;
				},
			},
		};
	}, initialStorage);
}

async function gotoMemos(page: Page, locale: "en" | "ko" = "en") {
	await gotoSafely({
		page,
		url: `/${locale}${PATHS.memos}`,
		regexp: new RegExp(`/${locale}${PATHS.memos}$`),
	});
}

async function readGuideStorage(page: Page): Promise<GuideStorage> {
	return page.evaluate(() => ({
		completed: localStorage.getItem("guide"),
		dismissed: localStorage.getItem("guideDismissed"),
		installVisited: localStorage.getItem("installGuideVisited"),
	}));
}

async function guideWriteCount(page: Page) {
	return page.evaluate(
		() =>
			(window as Window & { __guideWrites?: string[] }).__guideWrites?.length ??
			0,
	);
}

async function panelRequestCount(page: Page) {
	return page.evaluate(
		() =>
			(
				(window as Window & { __guideRequests?: string[] }).__guideRequests ??
				[]
			).filter((type) => type === "GET_SIDE_PANEL_OPEN").length,
	);
}

test.describe("선택형 가이드 생명주기 (Mocked)", () => {
	let store: MockSupabaseStore;

	test.beforeEach(async ({ page }) => {
		resetMockIds();
		store = new MockSupabaseStore();
		await setupSupabaseMocks(page, store);
	});

	test("첫 방문에는 선택 카드만 보이고 시작 전 패널을 조회하지 않는다", async ({
		page,
	}) => {
		await stubInstalledExtension(page);
		await gotoMemos(page);

		await expect(
			page.getByRole("heading", {
				name: "Want a quick guide to writing memos?",
			}),
		).toBeVisible();
		await expect(
			page.getByRole("heading", { name: "Write your first memo" }),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: "Learn How to Use" }),
		).toHaveCount(1);
		await expect(page.locator("#driver-popover-content")).toHaveCount(0);
		await page.waitForTimeout(700);
		expect(await panelRequestCount(page)).toBe(0);

		await page.getByRole("button", { name: "View guide" }).click();
		await expect(
			page.getByRole("heading", {
				name: "Want a quick guide to writing memos?",
			}),
		).toHaveCount(0);
		await expect(page.locator("#driver-popover-content")).toBeVisible();
		await expect(page.locator(".driver-popover-progress-text")).toContainText(
			"1 of 5",
		);
	});

	test("선택 카드는 목록 도구 아래에 있고 메모를 열어볼 수 있다", async ({
		page,
	}) => {
		const memoText = "Existing guide choice memo";
		store.addMemo(createMockMemo({ title: memoText, memo: memoText }));
		await stubInstalledExtension(page);
		await gotoMemos(page);

		const choice = page
			.getByRole("heading", { name: "Want a quick guide to writing memos?" })
			.locator("..");
		const refreshBox = await page.locator("#refresh").boundingBox();
		const choiceBox = await choice.boundingBox();
		expect(refreshBox).not.toBeNull();
		expect(choiceBox).not.toBeNull();
		if (!refreshBox || !choiceBox)
			throw new Error("Guide choice layout missing");
		expect(choiceBox.y).toBeGreaterThan(refreshBox.y + refreshBox.height);
		await expect(page.locator("#driver-popover-content")).toHaveCount(0);

		await page.locator(".memo-item", { hasText: memoText }).click();
		const dialog = page.getByRole("dialog");
		await expect(dialog.getByTestId("memo-textarea")).toHaveValue(memoText);
		await dialog.getByTestId("memo-close-button").click();
		await expect(dialog).toBeHidden();
		await expect(choice).toBeVisible();
		await expect(page.locator("#driver-popover-content")).toHaveCount(0);
	});

	test("건너뛰면 완료 없이 저장되고 새로고침 후에도 권유하지 않는다", async ({
		page,
	}) => {
		await stubInstalledExtension(page);
		await gotoMemos(page);
		await page.getByRole("button", { name: "Skip for now" }).click();

		await expect(page.getByRole("button", { name: "View guide" })).toHaveCount(
			0,
		);
		await expect
			.poll(() => readGuideStorage(page))
			.toEqual({
				completed: null,
				dismissed: "true",
				installVisited: null,
			});
		await expect(page.getByText("🎉 Guide completed")).toHaveCount(0);
		await expect(
			page.getByRole("link", { name: "Learn How to Use" }),
		).toHaveCount(1);
		await page.reload();
		await expect(
			page.getByRole("link", { name: "Learn How to Use" }),
		).toBeVisible();
		await expect(page.getByRole("button", { name: "View guide" })).toHaveCount(
			0,
		);
		await expect(page.locator("#driver-popover-content")).toHaveCount(0);
	});

	for (const exit of ["footer", "close", "escape"] as const) {
		test(`${exit} 종료는 완료하지 않고 폴링을 멈춘다`, async ({ page }) => {
			await stubInstalledExtension(page);
			await gotoMemos(page);
			await page.getByRole("button", { name: "View guide" }).click();
			await expect(page.locator("#driver-popover-content")).toBeVisible();

			if (exit === "footer") {
				await page.getByRole("button", { name: "Stop guide" }).click();
			} else if (exit === "close") {
				await page.getByRole("button", { name: "Close guide" }).click();
			} else {
				await page.keyboard.press("Escape");
			}

			await expect(page.locator("#driver-popover-content")).toBeHidden();
			await expect
				.poll(() => readGuideStorage(page))
				.toEqual({
					completed: null,
					dismissed: "true",
					installVisited: null,
				});
			await expect(page.getByText("🎉 Guide completed")).toHaveCount(0);
			const requestsAfterExit = await panelRequestCount(page);
			await page.waitForTimeout(650);
			expect(await panelRequestCount(page)).toBe(requestsAfterExit);
			await page.reload();
			await expect(
				page.getByRole("link", { name: "Learn How to Use" }),
			).toBeVisible();
			await expect(
				page.getByRole("button", { name: "View guide" }),
			).toHaveCount(0);
		});
	}

	test("설치 경유 2단계 완료는 완료 토스트를 한 번 보여주고 폴링을 멈춘다", async ({
		page,
	}) => {
		await stubInstalledExtension(page, { installVisited: true });
		await gotoMemos(page);
		await page.getByRole("button", { name: "View guide" }).click();
		await expect(page.locator(".driver-popover-progress-text")).toContainText(
			"1 of 2",
		);
		await page.locator(".driver-popover-next-btn").click();
		await expect(page.locator("#driver-popover-description")).toContainText(
			"Great! Now you can write memos",
		);
		await page.locator(".driver-popover-next-btn").click();

		await expect(page.locator("#driver-popover-content")).toBeHidden();
		await expect
			.poll(() => readGuideStorage(page))
			.toEqual({
				completed: "true",
				dismissed: null,
				installVisited: "1",
			});
		await expect(
			page.getByText("🎉 Guide completed", { exact: true }),
		).toHaveCount(1);
		expect(await guideWriteCount(page)).toBe(1);
		const requestsAfterCompletion = await panelRequestCount(page);
		await page.waitForTimeout(650);
		expect(await panelRequestCount(page)).toBe(requestsAfterCompletion);
	});

	test("남은 단계의 표적이 사라지면 한 번만 완료한다", async ({ page }) => {
		await stubInstalledExtension(page);
		await gotoMemos(page);
		await page.getByRole("button", { name: "View guide" }).click();
		await page.locator(".driver-popover-next-btn").click();
		await expect(page.locator("#driver-popover-description")).toContainText(
			"Great! Now you can write memos",
		);
		await page.evaluate(() => {
			for (const target of ["#category", "#settings", "#refresh"]) {
				document.querySelector(target)?.remove();
			}
		});
		await page.locator(".driver-popover-next-btn").click();

		await expect(page.locator("#driver-popover-content")).toBeHidden();
		await expect
			.poll(() => readGuideStorage(page))
			.toEqual({
				completed: "true",
				dismissed: null,
				installVisited: null,
			});
		await expect(
			page.getByText("🎉 Guide completed", { exact: true }),
		).toHaveCount(1);
		expect(await guideWriteCount(page)).toBe(1);
	});

	test("설정의 다시 보기는 모든 기록을 지우고 선택 카드로 돌아간다", async ({
		page,
	}) => {
		await stubInstalledExtension(page, {
			completed: true,
			dismissed: true,
			installVisited: true,
		});
		await gotoSafely({
			page,
			url: `/en${PATHS.memosSetting}`,
			regexp: new RegExp(PATHS.memosSetting),
		});
		await page.getByRole("button", { name: "Restart guide" }).click();
		await expect(page).toHaveURL(new RegExp(`/en${PATHS.memos}$`));
		await expect(
			page.getByRole("heading", {
				name: "Want a quick guide to writing memos?",
			}),
		).toBeVisible();
		await expect(page.locator("#driver-popover-content")).toHaveCount(0);
		await expect
			.poll(() => readGuideStorage(page))
			.toEqual({
				completed: null,
				dismissed: null,
				installVisited: null,
			});
		await page.waitForTimeout(650);
		expect(await panelRequestCount(page)).toBe(0);
	});

	for (const locale of ["en", "ko"] as const) {
		test(`${locale} 선택 카드와 종료 문구를 표시한다`, async ({ page }) => {
			await stubInstalledExtension(page);
			await gotoMemos(page, locale);
			const copy =
				locale === "en"
					? {
							title: "Want a quick guide to writing memos?",
							start: "View guide",
							skip: "Skip for now",
							exit: "Stop guide",
							close: "Close guide",
						}
					: {
							title: "메모하는 법을 짧게 볼까요?",
							start: "가이드 보기",
							skip: "지금은 건너뛰기",
							exit: "그만 보기",
							close: "가이드 닫기",
						};
			await expect(
				page.getByRole("heading", { name: copy.title }),
			).toBeVisible();
			await expect(page.getByRole("button", { name: copy.skip })).toBeVisible();
			await page.getByRole("button", { name: copy.start }).click();
			await expect(page.getByRole("button", { name: copy.exit })).toBeVisible();
			await expect(
				page.getByRole("button", { name: copy.close }),
			).toBeVisible();
		});
	}
});
