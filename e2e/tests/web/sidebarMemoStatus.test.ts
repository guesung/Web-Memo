import type { Page } from "@playwright/test";
import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { LANGUAGE } from "../lib";
import { MockSupabaseStore, setupSupabaseMocks } from "../lib/mocks";

const CATEGORY_NAME = "StatusKeep";
const STATUS_PATHS = [
	PATHS.memos,
	PATHS.memosWish,
	PATHS.memosReading,
	PATHS.memosStar,
] as const;

/** 사이드바 카테고리는 서버가 읽어 목으로 못 채우므로 화면에서 만든다. */
const createCategory = async (page: Page) => {
	const sidebar = page.locator('[data-sidebar="sidebar"]');
	await sidebar.getByRole("button", { name: "Add category" }).click();
	const addInput = sidebar.getByPlaceholder("Add category");
	await addInput.fill(CATEGORY_NAME);
	await addInput.press("Enter");
	await expect(
		sidebar.getByRole("link", { name: CATEGORY_NAME }),
	).toBeVisible();
};

test.describe("사이드바의 메모 상태 필터 (Mocked)", () => {
	test.beforeEach(async ({ page }) => {
		await setupSupabaseMocks(page, new MockSupabaseStore());
	});

	test("위시리스트·읽는 중·중요 항목은 사이드바에 없다", async ({ page }) => {
		await page.goto(`/${LANGUAGE}${PATHS.memos}`);
		const sidebar = page.locator('[data-sidebar="sidebar"]');
		await expect(sidebar.getByRole("link", { name: "My memos" })).toBeVisible();

		for (const path of [PATHS.memosWish, PATHS.memosReading, PATHS.memosStar]) {
			await expect(sidebar.locator(`a[href$="${path}"]`)).toHaveCount(0);
		}
	});

	for (const path of STATUS_PATHS) {
		test(`${path}에서 「내 메모」가 활성이고 카테고리 링크가 경로를 유지한다`, async ({
			page,
		}) => {
			await page.goto(`/${LANGUAGE}${path}`);
			await createCategory(page);
			const sidebar = page.locator('[data-sidebar="sidebar"]');

			await expect(
				sidebar.getByRole("link", { name: "My memos" }),
			).toHaveAttribute("aria-current", "page");
			const categoryLink = sidebar.getByRole("link", { name: CATEGORY_NAME });
			await expect(categoryLink).toHaveAttribute(
				"href",
				`/${LANGUAGE}${path}?category=${encodeURIComponent(CATEGORY_NAME)}`,
			);
		});
	}

	test("하이라이트에서는 카테고리 링크가 /memos로 간다", async ({ page }) => {
		await page.goto(`/${LANGUAGE}${PATHS.highlights}`);
		await createCategory(page);
		const sidebar = page.locator('[data-sidebar="sidebar"]');

		await expect(
			sidebar.getByRole("link", { name: "My memos" }),
		).not.toHaveAttribute("aria-current", "page");
		await expect(
			sidebar.getByRole("link", { name: CATEGORY_NAME }),
		).toHaveAttribute(
			"href",
			`/${LANGUAGE}${PATHS.memos}?category=${encodeURIComponent(CATEGORY_NAME)}`,
		);
	});
});
