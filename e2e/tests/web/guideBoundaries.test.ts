import type { Page, Route } from "@playwright/test";
import { PATHS, SUPABASE } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { gotoSafely } from "../lib";
import {
	createMockMemo,
	MockSupabaseStore,
	resetMockIds,
	setupSupabaseMocks,
} from "../lib/mocks";

async function stubInstalledExtension(page: Page, pending = false) {
	await page.addInitScript((waitForManifest) => {
		(window as unknown as { chrome: unknown }).chrome = {
			runtime: {
				sendMessage: async (
					_extensionId: string,
					message: { type: string },
				) => {
					if (message.type !== "GET_EXTENSION_MANIFEST") return undefined;
					if (waitForManifest) return new Promise(() => {});
					return { name: "Web Memo", version: "1.0", manifest_version: 3 };
				},
			},
		};
	}, pending);
}

async function gotoMemos(page: Page, locale: "en" | "ko" = "en", query = "") {
	await gotoSafely({
		page,
		url: `/${locale}${PATHS.memos}${query}`,
		regexp: new RegExp(`/${locale}${PATHS.memos}`),
	});
}

function isMemoListGet(route: Route) {
	const url = new URL(route.request().url());
	return (
		route.request().method() === "GET" &&
		!url.searchParams.get("select")?.startsWith("url")
	);
}

test.describe("첫 메모 안내 경계 (Mocked)", () => {
	let store: MockSupabaseStore;
	test.beforeEach(async ({ page }) => {
		resetMockIds();
		store = new MockSupabaseStore();
		await setupSupabaseMocks(page, store);
	});

	test("확장 확인 응답이 대기 중이면 CTA 자리만 로딩하고 가이드를 권유하지 않는다", async ({
		page,
	}) => {
		await stubInstalledExtension(page, true);
		await gotoMemos(page);

		const emptyState = page
			.getByRole("heading", { name: "Write your first memo" })
			.locator("..");
		await expect(emptyState.locator("ol > li")).toHaveCount(3);
		await expect(emptyState.locator(".skeleton-shimmer")).toBeVisible();
		await expect(page.getByRole("button", { name: "View guide" })).toHaveCount(
			0,
		);
		await expect(
			page.getByRole("link", { name: "Install Extension" }),
		).toHaveCount(0);
		await expect(
			page.getByRole("link", { name: "Learn How to Use" }),
		).toHaveCount(0);
	});

	for (const key of ["guide", "guideDismissed"] as const) {
		test(`기존 ${key}=true 사용자는 설치 상태에서도 권유와 팝오버를 보지 않는다`, async ({
			page,
		}) => {
			await stubInstalledExtension(page);
			await page.addInitScript((storageKey) => {
				localStorage.removeItem("guide");
				localStorage.removeItem("guideDismissed");
				localStorage.setItem(storageKey, "true");
			}, key);
			await gotoMemos(page);

			await expect(
				page.getByRole("link", { name: "Learn How to Use" }),
			).toBeVisible();
			await expect(
				page.getByRole("button", { name: "View guide" }),
			).toHaveCount(0);
			await expect(page.locator("#driver-popover-content")).toHaveCount(0);
		});
	}

	test("영어와 한국어 모두 첫 메모 세 단계와 설치 링크를 보여준다", async ({
		page,
	}) => {
		await gotoMemos(page);
		await expect(
			page.getByRole("heading", { name: "Write your first memo" }),
		).toBeVisible();
		await expect(page.locator("section ol > li")).toHaveText([
			/Go to a page you want to remember/,
			/Open the side panel with (Alt|Option) \+ S/,
			/Write a memo and check its save status/,
		]);
		await expect(
			page.getByRole("link", { name: "Install Extension" }),
		).toBeVisible();

		await gotoMemos(page, "ko");
		await expect(
			page.getByRole("heading", { name: "첫 메모를 남겨보세요" }),
		).toBeVisible();
		await expect(page.locator("section ol > li")).toHaveText([
			/메모할 웹페이지로 이동해요/,
			/(Alt|Option) \+ S로 사이드 패널을 열어요/,
			/메모를 적고 저장 상태를 확인해요/,
		]);
		await expect(
			page.getByRole("link", { name: "확장 프로그램 설치하기" }),
		).toBeVisible();
	});

	test("메모 목록 응답 대기 중에는 첫 메모 안내를 그리지 않는다", async ({
		page,
	}) => {
		let releaseMemo: (() => void) | undefined;
		const memoGate = new Promise<void>((resolve) => {
			releaseMemo = resolve;
		});
		let receivedMemo: (() => void) | undefined;
		const memoReceived = new Promise<void>((resolve) => {
			receivedMemo = resolve;
		});
		await page.route(`${SUPABASE.url}/rest/v1/memo**`, async (route) => {
			if (!isMemoListGet(route)) return route.fallback();
			receivedMemo?.();
			await memoGate;
			await route.fallback();
		});

		try {
			await page.goto(`/en${PATHS.memos}?view=list`);
			await memoReceived;
			await expect(
				page.locator('[aria-hidden="true"] .skeleton-shimmer').first(),
			).toBeVisible();
			await expect(
				page.getByRole("heading", { name: "Write your first memo" }),
			).toHaveCount(0);
		} finally {
			releaseMemo?.();
		}
		await expect(
			page.getByRole("heading", { name: "Write your first memo" }),
		).toBeVisible();
	});

	for (const query of ["", "?view=list"]) {
		test(`메모 조회 실패${query || " (grid)"}에는 오류와 재시도를 보이고, 복구 후 첫 메모 안내를 보여준다`, async ({
			page,
		}) => {
			let shouldFail = true;
			await page.route(`${SUPABASE.url}/rest/v1/memo**`, async (route) => {
				if (!isMemoListGet(route)) return route.fallback();
				if (!shouldFail) return route.fallback();
				await route.fulfill({
					status: 503,
					contentType: "application/json",
					body: JSON.stringify({ message: "Mock memo list unavailable" }),
				});
			});
			await gotoMemos(page, "en", query);

			const alert = page
				.getByRole("alert")
				.filter({ hasText: "Something went wrong" });
			await expect(alert).toBeVisible();
			await expect(
				page.getByRole("heading", { name: "Write your first memo" }),
			).toHaveCount(0);
			shouldFail = false;
			await alert.getByRole("button", { name: "Try again" }).click();
			await expect(alert).toHaveCount(0);
			await expect(
				page.getByRole("heading", { name: "Write your first memo" }),
			).toBeVisible();
		});
	}

	test("검색·도메인 결과가 0건이면 전용 빈 상태를 보여준다", async ({
		page,
	}) => {
		store.addMemo(
			createMockMemo({ title: "Existing memo", url: "https://example.com/a" }),
		);
		await gotoMemos(page);
		await expect(page.locator(".memo-item")).toHaveCount(1);

		await page.getByPlaceholder("Search memos").fill("no-such-memo");
		await expect(page.getByText("No results")).toBeVisible();
		await expect(
			page.getByRole("heading", { name: "Write your first memo" }),
		).toHaveCount(0);

		await gotoMemos(page, "en", "?domain=missing.example");
		await expect(page.getByText("No memos from this domain")).toBeVisible();
		await expect(
			page.getByRole("heading", { name: "Write your first memo" }),
		).toHaveCount(0);
	});
});
