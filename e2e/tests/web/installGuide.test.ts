import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/web";
import {
	createMockMemo,
	MockSupabaseStore,
	setupSupabaseMocks,
} from "../lib/mocks";
import { restoreWebAuthCookies } from "../lib/restoreWebAuthCookies";

/**
 * 확장이 설치된 것처럼 웹→확장 메시지에 답한다.
 * @description runtime.id를 두지 않아 웹 코드의 isExtension()은 그대로 false다. 브리지만 메시지를 보낸다.
 * `window.__panelOpen`이 패널 열림 상태이고, 버튼 요청에 성공하면 열린 것으로 바꾼다.
 * `window.__guestMemos`는 로그인 전에 이 기기에 저장된 메모다. `supportsGuestMemos`가 false면 옛 확장처럼 응답하지 않는다.
 */
const stubExtensionBridge = async (
	page: Page,
	{
		panelOpenOnClick,
		supportsGuestMemos = true,
	}: { panelOpenOnClick: boolean; supportsGuestMemos?: boolean },
) => {
	await page.addInitScript(
		({ openOnClick, guestMemosSupported }) => {
			const state = window as unknown as {
				__panelOpen: boolean;
				__guestMemos: unknown[];
			};
			state.__panelOpen = false;
			state.__guestMemos = [];
			(window as unknown as { chrome: unknown }).chrome = {
				runtime: {
					sendMessage: async (
						_extensionId: string,
						message: { type: string },
					) => {
						if (message.type === "OPEN_SIDE_PANEL_FROM_WEB") {
							if (openOnClick) state.__panelOpen = true;
							return { success: openOnClick };
						}
						if (message.type === "GET_SIDE_PANEL_OPEN") {
							if (state.__panelOpen) return true;
							throw new Error("Could not establish connection");
						}
						if (
							message.type === "GET_GUEST_PAGE_MEMOS" &&
							guestMemosSupported
						) {
							return { memos: state.__guestMemos };
						}
						return undefined;
					},
				},
			};
		},
		{ openOnClick: panelOpenOnClick, guestMemosSupported: supportsGuestMemos },
	);
};

test.use({
	storageState: { cookies: [], origins: [] },
});

test.describe("비로그인 설치 가이드", () => {
	let store: MockSupabaseStore;

	test.beforeEach(async ({ page }) => {
		store = new MockSupabaseStore();
		await setupSupabaseMocks(page, store);
	});

	test("로그인 없이 설치 가이드의 패널 열기 버튼과 두 단계를 볼 수 있다.", async ({
		page,
	}) => {
		const response = await page.goto("/ko/install?ext_cid=install-guide-test");

		expect(response?.status()).toBe(200);
		expect(new URL(page.url()).pathname).toBe("/ko/install");
		expect(new URL(page.url()).searchParams.get("ext_cid")).toBe(
			"install-guide-test",
		);
		await expect(page.locator("main h1")).toBeVisible();
		await expect(page.locator("main ol > li")).toHaveCount(2);
		await expect(
			page.getByRole("button", { name: "사이드 패널 열기" }),
		).toBeVisible();
	});

	test("확장이 패널을 열지 못하면 툴바 아이콘으로 여는 방법을 안내한다.", async ({
		page,
	}) => {
		await page.goto("/ko/install");

		// 웹 E2E 브라우저에는 확장이 없어 패널 열기 요청이 실패한다.
		const panelFeedback = page
			.getByRole("button", { name: "사이드 패널 열기" })
			.locator("..")
			.locator("..")
			.getByRole("status");
		await expect(panelFeedback).toHaveCount(0);
		await page.getByRole("button", { name: "사이드 패널 열기" }).click();

		await expect(panelFeedback).toContainText("퍼즐 아이콘");
	});

	test("버튼으로 패널을 열면 1단계를 완료로 바꾸고 2단계를 강조한다.", async ({
		page,
	}) => {
		await stubExtensionBridge(page, { panelOpenOnClick: true });
		await page.goto("/ko/install");

		const steps = page.locator("main ol > li");
		await expect(steps.nth(0)).toHaveAttribute("aria-current", "step");

		await page.getByRole("button", { name: "사이드 패널 열기" }).click();

		await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
		await expect(steps.nth(0).getByLabel("완료")).toBeVisible();
		await expect(
			page
				.getByRole("button", { name: "사이드 패널 열기" })
				.locator("..")
				.locator("..")
				.getByRole("status"),
		).toHaveCount(0);
	});

	test("툴바 아이콘 등 버튼 밖에서 패널을 열어도 2단계로 넘어간다.", async ({
		page,
	}) => {
		await stubExtensionBridge(page, { panelOpenOnClick: false });
		await page.goto("/ko/install");

		const steps = page.locator("main ol > li");
		await expect(steps.nth(0)).toHaveAttribute("aria-current", "step");

		await page.evaluate(() => {
			(window as unknown as { __panelOpen: boolean }).__panelOpen = true;
		});

		await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
	});

	test("패널을 연 뒤 다른 창에서 로그인해도 2단계를 유지하고 하단 로그인 안내가 사라진다.", async ({
		page,
	}) => {
		await stubExtensionBridge(page, { panelOpenOnClick: false });
		await page.goto("/ko/install");
		await page.evaluate(() => {
			(window as unknown as { __panelOpen: boolean }).__panelOpen = true;
		});

		const steps = page.locator("main ol > li");
		await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
		await expect(page.locator('main a[href*="/login"]')).toHaveCount(1);
		await restoreWebAuthCookies(page.context());

		await expect(page.locator('main a[href*="/login"]')).toHaveCount(0);
		await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
		await expect(steps.nth(0).getByLabel("완료")).toBeVisible();
	});

	for (const copy of [
		{
			lng: "ko",
			openPanel: "사이드 패널 열기",
			stepTitle: "바로 메모를 써요",
			memoButton: "내 메모 보기",
			pending: "첫 메모를 작성하면 여기에 표시돼요.",
			saved: "메모가 저장됐어요.",
		},
		{
			lng: "en",
			openPanel: "Open side panel",
			stepTitle: "Start writing right away",
			memoButton: "View my memos",
			pending: "Your first memo will show up here once you write it.",
			saved: "Your memo has been saved.",
		},
	] as const) {
		test(`${copy.lng}: 현재 페이지에 본문 있는 메모가 저장되면 메모 목록으로 이동할 수 있다.`, async ({
			page,
		}) => {
			await stubExtensionBridge(page, { panelOpenOnClick: true });
			await page.goto(`/${copy.lng}/install`);
			const url = page.url();
			store.addMemo(
				createMockMemo({
					url,
					memo: "예전에 작성한 메모",
					created_at: "2026-01-01T00:00:00.000Z",
					updated_at: "2026-01-01T00:00:00.000Z",
				}),
			);
			store.addMemo(
				createMockMemo({ url: `${url}/other`, memo: "다른 페이지의 메모" }),
			);
			await page.getByRole("button", { name: copy.openPanel }).click();
			await restoreWebAuthCookies(page.context());

			const step = page.locator("main ol > li").nth(1);
			const memoButton = page.getByRole("button", { name: copy.memoButton });
			await expect(page.locator('main a[href*="/login"]')).toHaveCount(0);
			await expect(step).toHaveAttribute("aria-current", "step");
			await expect(step).toContainText(copy.stepTitle);
			await expect(memoButton).toHaveCount(0);
			await expect(
				page.locator("main ol + div").getByRole("status"),
			).toHaveText(copy.pending);

			const emptyMemo = store.addMemo(
				createMockMemo({
					url,
					memo: "  ",
					created_at: new Date().toISOString(),
					updated_at: new Date().toISOString(),
				}),
			);
			await page.waitForTimeout(1_200);
			await expect(memoButton).toHaveCount(0);

			store.updateMemo(emptyMemo.id, { memo: "첫 메모를 작성했어요" });
			await expect(
				page.locator("main ol + div").getByRole("status"),
			).toHaveText(copy.saved);
			await expect(memoButton).toBeVisible();
			await expect(page).toHaveURL(new RegExp(`/${copy.lng}/install$`));
			await memoButton.click();
			await expect
				.poll(() => page.url(), { timeout: 15_000 })
				.toMatch(new RegExp(`/${copy.lng}/memos(?:[/?]|$)`));
		});
	}

	test("패널이 닫혀 있으면 다른 창에서 로그인해도 1단계를 유지한다.", async ({
		page,
	}) => {
		await page.goto("/ko/install");
		await restoreWebAuthCookies(page.context());
		await page.waitForTimeout(1_200);

		const steps = page.locator("main ol > li");
		await expect(steps.nth(0)).toHaveAttribute("aria-current", "step");
		await expect(steps.nth(1)).not.toHaveAttribute("aria-current", "step");
	});

	test("로그인 전에 첫 메모를 저장하면 두 단계를 완료로 바꾸고 로그인 버튼을 보여준다.", async ({
		page,
	}) => {
		await stubExtensionBridge(page, { panelOpenOnClick: true });
		await page.addInitScript(() => {
			const events: Array<{ name: string; params: unknown }> = [];
			Object.defineProperty(window, "__installGuideEvents", { value: events });
			Object.defineProperty(window, "gtag", {
				configurable: true,
				get: () => (command: string, name: string, params: unknown) => {
					if (command === "event") events.push({ name, params });
				},
				set: () => undefined,
			});
		});
		await page.goto("/ko/install?ext_cid=install-guide-test");
		await page.getByRole("button", { name: "사이드 패널 열기" }).click();

		const steps = page.locator("main ol > li");
		const status = page.locator("main ol + div").getByRole("status");
		const bottomLoginLink = page.locator('main p a[href*="/login"]');
		await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
		await expect(status).toHaveText("첫 메모를 작성하면 여기에 표시돼요.");
		await expect(bottomLoginLink).toHaveCount(1);

		await page.evaluate(() => {
			const now = new Date().toISOString();
			(window as unknown as { __guestMemos: unknown[] }).__guestMemos = [
				{
					id: -1,
					memo: "로그인 없이 쓴 메모",
					created_at: now,
					updated_at: now,
				},
			];
		});

		await expect(status).toHaveText("메모가 이 기기에 저장됐어요.");
		await expect(steps.nth(0).getByLabel("완료")).toBeVisible();
		await expect(steps.nth(1).getByLabel("완료")).toBeVisible();
		await expect(
			page.getByText("로그인하면 이 기기에 쓴 메모가 계정으로 옮겨져요."),
		).toBeVisible();
		await expect(bottomLoginLink).toHaveCount(0);
		await page.waitForTimeout(1_500);
		const savedEvents = await page.evaluate(() =>
			(
				window as unknown as {
					__installGuideEvents: Array<{ name: string; params: unknown }>;
				}
			).__installGuideEvents.filter(
				(event) => event.name === "install_guide_memo_saved",
			),
		);
		expect(savedEvents).toHaveLength(1);
		expect(savedEvents[0].params).toMatchObject({ source: "guest" });

		const loginButton = page.getByRole("link", {
			name: "로그인하고 다른 기기에서도 보기",
		});
		await expect(loginButton).toBeVisible();
		await loginButton.click();
		await expect(page).toHaveURL(/\/ko\/login/);
		expect(new URL(page.url()).searchParams.get("ext_cid")).toBe(
			"install-guide-test",
		);
	});

	test("로그인 전에 저장한 뒤 다른 창에서 로그인하면 완료 상태는 두고 문구와 버튼만 바뀐다.", async ({
		page,
	}) => {
		await stubExtensionBridge(page, { panelOpenOnClick: true });
		await page.goto("/ko/install");
		await page.getByRole("button", { name: "사이드 패널 열기" }).click();
		await page.evaluate(() => {
			const now = new Date().toISOString();
			(window as unknown as { __guestMemos: unknown[] }).__guestMemos = [
				{
					id: -1,
					memo: "로그인 없이 쓴 메모",
					created_at: now,
					updated_at: now,
				},
			];
		});
		const status = page.locator("main ol + div").getByRole("status");
		await expect(status).toHaveText("메모가 이 기기에 저장됐어요.");

		await restoreWebAuthCookies(page.context());

		await expect(status).toHaveText("메모가 저장됐어요.");
		await expect(
			page.getByRole("button", { name: "내 메모 보기" }),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: "로그인하고 다른 기기에서도 보기" }),
		).toHaveCount(0);
		const steps = page.locator("main ol > li");
		await expect(steps.nth(0).getByLabel("완료")).toBeVisible();
		await expect(steps.nth(1).getByLabel("완료")).toBeVisible();
	});

	test("로그인만 했다면 계정의 메모가 있어도 저장 완료로 바꾸지 않는다.", async ({
		page,
	}) => {
		await stubExtensionBridge(page, { panelOpenOnClick: true });
		await page.goto("/ko/install");
		const url = page.url();
		await page.getByRole("button", { name: "사이드 패널 열기" }).click();
		await expect(page.locator('main p a[href*="/login"]')).toHaveCount(1);

		// 로그인하는 사이 계정으로 이전된 메모가 서버에 생긴 상황이다.
		store.addMemo(
			createMockMemo({
				url,
				memo: "계정으로 옮겨진 메모",
				created_at: new Date().toISOString(),
				updated_at: new Date().toISOString(),
			}),
		);
		await restoreWebAuthCookies(page.context());
		await expect(page.locator('main p a[href*="/login"]')).toHaveCount(0);
		await page.waitForTimeout(2_500);

		await expect(page.locator("main ol + div").getByRole("status")).toHaveText(
			"첫 메모를 작성하면 여기에 표시돼요.",
		);
		await expect(
			page.getByRole("button", { name: "내 메모 보기" }),
		).toHaveCount(0);
	});

	test("옛 확장이 응답하지 않으면 로그인 전 저장을 감지하지 못하고 대기 문구와 하단 안내를 유지한다.", async ({
		page,
	}) => {
		await stubExtensionBridge(page, {
			panelOpenOnClick: true,
			supportsGuestMemos: false,
		});
		await page.goto("/ko/install");
		await page.getByRole("button", { name: "사이드 패널 열기" }).click();
		await expect(page.locator("main ol > li").nth(1)).toHaveAttribute(
			"aria-current",
			"step",
		);
		await page.waitForTimeout(2_500);

		await expect(page.locator("main ol + div").getByRole("status")).toHaveText(
			"첫 메모를 작성하면 여기에 표시돼요.",
		);
		await expect(page.locator('main p a[href*="/login"]')).toHaveCount(1);
	});

	test("웹 로그인 링크는 설치 유입 ID를 로그인 화면까지 전달한다.", async ({
		page,
	}) => {
		await page.goto("/ko/install?ext_cid=install-guide-test");

		const loginLink = page.locator('main p a[href*="/login"]');
		await expect(loginLink).toHaveCount(1);
		await loginLink.click();

		await expect(page).toHaveURL(/\/ko\/login/);
		expect(new URL(page.url()).searchParams.get("ext_cid")).toBe(
			"install-guide-test",
		);
		await expect(page.getByTestId("google-login-button")).toBeVisible();
	});

	test("모바일에서는 미리보기 다음에 두 단계가 세로로 배치된다.", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto("/ko/install");

		const preview = page.getByRole("img", { name: /미리보기/ });
		const steps = page.locator("main ol");
		await expect(preview).toBeVisible();
		await expect(steps).toBeVisible();

		const previewBox = await preview.boundingBox();
		const stepsBox = await steps.boundingBox();
		if (!previewBox || !stepsBox) {
			throw new Error("설치 가이드의 미리보기와 단계가 표시되어야 합니다.");
		}
		expect(stepsBox.y).toBeGreaterThanOrEqual(previewBox.y + previewBox.height);
	});

	test("데스크톱에서는 미리보기 왼쪽과 두 단계 오른쪽이 나란히 보인다.", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		await page.goto("/ko/install");

		const preview = page.getByRole("img", { name: /미리보기/ });
		const steps = page.locator("main ol");
		await expect(preview).toBeVisible();
		await expect(steps).toBeVisible();

		const previewBox = await preview.boundingBox();
		const stepsBox = await steps.boundingBox();
		if (!previewBox || !stepsBox) {
			throw new Error("설치 가이드의 미리보기와 단계가 표시되어야 합니다.");
		}
		expect(stepsBox.x).toBeGreaterThanOrEqual(previewBox.x + previewBox.width);
	});
});
