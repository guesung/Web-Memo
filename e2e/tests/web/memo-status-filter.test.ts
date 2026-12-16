import type { Page } from "@playwright/test";
import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { gotoSafely, LANGUAGE } from "../lib";
import {
	createMockMemo,
	MockSupabaseStore,
	resetMockIds,
	setupSupabaseMocks,
} from "../lib/mocks";

const getStatusFilter = (page: Page) =>
	page.getByRole("navigation", { name: "Memo type" });

test.describe("메모 상태 필터 칩 (Mocked)", () => {
	let store: MockSupabaseStore;

	test.beforeEach(async ({ page }) => {
		resetMockIds();
		store = new MockSupabaseStore();
		store.addMemo(createMockMemo({ title: "일반 메모" }));
		await setupSupabaseMocks(page, store);
	});

	test("칩을 누르면 해당 필터 주소로 이동하고 선택 칩에 aria-current가 붙는다", async ({
		page,
	}) => {
		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memos}`,
			regexp: new RegExp(`${PATHS.memos}$`),
		});
		const filter = getStatusFilter(page);
		await expect(filter.getByRole("link")).toHaveText([
			"Memos",
			"Wishlist",
			"Reading",
			"Starred",
		]);
		await expect(filter.getByRole("link", { name: "Memos" })).toHaveAttribute(
			"aria-current",
			"page",
		);

		for (const [name, path] of [
			["Wishlist", PATHS.memosWish],
			["Reading", PATHS.memosReading],
			["Starred", PATHS.memosStar],
			["Memos", PATHS.memos],
		] as const) {
			await filter.getByRole("link", { name }).click();
			await expect(page).toHaveURL(new RegExp(`${path}$`));
			await expect(filter.getByRole("link", { name })).toHaveAttribute(
				"aria-current",
				"page",
			);
			await expect(filter.locator('[aria-current="page"]')).toHaveCount(1);
		}
	});

	test("칩을 바꿔도 category·view·sort는 이어지고 domain·id는 버려진다", async ({
		page,
	}) => {
		await page.goto(
			`/${LANGUAGE}${PATHS.memos}?category=Work&view=list&sort=created_at&domain=velog.io&id=1`,
		);
		const wishChip = getStatusFilter(page).getByRole("link", {
			name: "Wishlist",
		});
		await expect(wishChip).toBeVisible();

		// id가 있으면 메모 상세 다이얼로그가 열려 칩을 가리므로, 링크 주소로 먼저 확인한다
		const href = await wishChip.getAttribute("href");
		const hrefUrl = new URL(href ?? "", page.url());
		expect(hrefUrl.pathname).toMatch(new RegExp(`${PATHS.memosWish}$`));
		expect(Object.fromEntries(hrefUrl.searchParams)).toEqual({
			category: "Work",
			view: "list",
			sort: "created_at",
		});

		await page.keyboard.press("Escape");
		await wishChip.click();

		await expect(page).toHaveURL(new RegExp(`${PATHS.memosWish}\\?`));
		const url = new URL(page.url());
		expect(Object.fromEntries(url.searchParams)).toEqual({
			category: "Work",
			view: "list",
			sort: "created_at",
		});
	});
});

test.describe("상태 필터 빈 상태 (Mocked)", () => {
	test.beforeEach(async ({ page }) => {
		resetMockIds();
		const store = new MockSupabaseStore();
		store.addMemo(createMockMemo({ title: "일반 메모" }));
		await setupSupabaseMocks(page, store);
	});

	for (const { path, title } of [
		{ path: PATHS.memosWish, title: "No memos in your wishlist yet" },
		{ path: PATHS.memosReading, title: "No memos marked as reading" },
		{ path: PATHS.memosStar, title: "No starred memos yet" },
	]) {
		test(`${path}가 비면 전용 빈 상태를 보이고 「메모 보기」로 /memos에 돌아간다`, async ({
			page,
		}) => {
			await page.goto(`/${LANGUAGE}${path}?category=Work`);

			await expect(page.getByRole("heading", { name: title })).toBeVisible();
			await expect(page.getByText("Create your first memo")).toHaveCount(0);
			// 빈 상태에서도 칩은 그대로 보인다
			await expect(getStatusFilter(page)).toBeVisible();

			await page.getByRole("link", { name: "View memos" }).click();

			await expect(page).toHaveURL(
				new RegExp(`${PATHS.memos}\\?category=Work$`),
			);
		});
	}
});
