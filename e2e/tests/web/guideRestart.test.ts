import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { gotoSafely, LANGUAGE } from "../lib";
import {
	MockSupabaseStore,
	resetMockIds,
	setupSupabaseMocks,
} from "../lib/mocks";

test.describe("가이드 다시 보기 (Mocked)", () => {
	test.beforeEach(async ({ page }) => {
		resetMockIds();
		await setupSupabaseMocks(page, new MockSupabaseStore());
		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memosSetting}`,
			regexp: new RegExp(PATHS.memosSetting),
		});
	});

	test("확장이 감지되지 않으면 첫 메모 순서와 설치 버튼을 보여준다.", async ({
		page,
	}) => {
		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memos}`,
			regexp: new RegExp(PATHS.memos),
		});
		await expect(
			page.getByText("Go to a page you want to remember"),
		).toBeVisible();
		await expect(
			page.getByText("Write a memo and check its save status"),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: "Install Extension" }),
		).toBeVisible();
		await expect(page.getByRole("button", { name: "View guide" })).toHaveCount(
			0,
		);
	});

	test("확장이 감지되지 않으면 이동하지 않고 사유를 안내한다.", async ({
		page,
	}) => {
		const guideNotice = page.getByRole("status").filter({
			hasText: "extension wasn't detected",
		});
		await expect(guideNotice).toHaveCount(0);

		await page.getByRole("button", { name: "Restart guide" }).click();

		await expect(guideNotice).toBeVisible();
		await expect(page).toHaveURL(new RegExp(PATHS.memosSetting));
	});
});
