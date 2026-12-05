import type { Page } from "@playwright/test";
import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { gotoSafely, LANGUAGE } from "../lib";
import {
	createMockCategory,
	createMockMemo,
	MockSupabaseStore,
	resetMockIds,
	setupSupabaseMocks,
} from "../lib/mocks";

/** 카테고리가 있는 카드와 없는 카드의 제목. */
const CATEGORIZED_TITLE = "카테고리가 있는 메모";
const UNCATEGORIZED_TITLE = "카테고리가 없는 메모";

/** 제목으로 메모 카드를 집는다. */
const getMemoCard = (page: Page, title: string) =>
	page.locator(".memo-item", { hasText: title });

/** 메모 PATCH 요청을 기다려 body를 돌려준다. */
const waitForMemoPatchBody = async (
	page: Page,
	trigger: () => Promise<void>,
) => {
	const requestPromise = page.waitForRequest(
		(request) =>
			request.method() === "PATCH" && request.url().includes("/rest/v1/memo?"),
	);
	await trigger();

	return (await requestPromise).postDataJSON();
};

/** 메모 PATCH 중 카테고리를 바꾸는 요청만 기다린다. 편집 모달은 본문 자동 저장 PATCH도 보낸다. */
const waitForCategoryPatchBody = async (
	page: Page,
	trigger: () => Promise<void>,
) => {
	const requestPromise = page.waitForRequest(
		(request) =>
			request.method() === "PATCH" &&
			request.url().includes("/rest/v1/memo?") &&
			"category_id" in (request.postDataJSON() ?? {}),
	);
	await trigger();

	return (await requestPromise).postDataJSON();
};

/** 카드를 눌러 편집 모달을 연다. */
const openMemoDialog = async (page: Page, title: string) => {
	await getMemoCard(page, title).click();
	const dialog = page.locator('[role="dialog"]');
	await expect(dialog.getByTestId("memo-textarea")).toBeVisible();

	return dialog;
};

/** 카드의 ⋮ → "Change category"로 팝업을 연다. */
const openPopupFromOption = async (page: Page, title: string) => {
	await getMemoCard(page, title).getByTestId("memo-option").click();
	await page.getByRole("menuitem", { name: "Change category" }).click();
	await expect(page.getByTestId("category-popover")).toBeVisible();
};

test.describe("웹 메모 카드의 카테고리 팝업 (Mocked)", () => {
	let store: MockSupabaseStore;
	let workCategoryId: number;

	test.beforeEach(async ({ page }) => {
		resetMockIds();
		store = new MockSupabaseStore();

		workCategoryId = store.addCategory(createMockCategory({ name: "Work" })).id;
		store.addMemo(
			createMockMemo({
				title: CATEGORIZED_TITLE,
				category_id: workCategoryId,
			}),
		);
		store.addMemo(createMockMemo({ title: UNCATEGORIZED_TITLE }));

		await setupSupabaseMocks(page, store);
		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memos}`,
			regexp: new RegExp(PATHS.memos),
		});
	});

	// 팝업 목록은 서버에서 내려온 계정의 카테고리라 목 저장소와 별개다. 이름을 하드코딩하지 않고 첫 항목을 쓴다.
	test("⋮ 메뉴에서 열면 검색창에 포커스가 가고, 카테고리를 고르면 저장되며, 다시 열면 그 카테고리에 체크가 붙는다.", async ({
		page,
	}) => {
		await openPopupFromOption(page, UNCATEGORIZED_TITLE);

		const popover = page.getByTestId("category-popover");
		await expect(popover.getByPlaceholder("Search categories")).toBeFocused();
		await expect(popover.getByTestId("category-remove-item")).toHaveCount(0);

		const firstOption = popover.getByRole("option").first();
		const categoryName =
			(await firstOption.getAttribute("data-category-name"))?.trim() ?? "";
		expect(categoryName).not.toBe("");
		await popover.getByPlaceholder("Search categories").fill(categoryName);
		await expect(
			popover.getByRole("option", { name: categoryName, exact: true }),
		).toBeVisible();

		const patchBody = await waitForMemoPatchBody(page, () =>
			popover.getByRole("option", { name: categoryName, exact: true }).click(),
		);

		expect(typeof patchBody.category_id).toBe("number");
		await expect(popover).toBeHidden();
		await expect(
			page.getByText("Category changed", { exact: true }),
		).toBeVisible();

		await openPopupFromOption(page, UNCATEGORIZED_TITLE);
		await expect(
			popover
				.getByRole("option", { name: categoryName, exact: true })
				.locator("svg"),
		).toBeVisible();
	});

	test("앞쪽 항목에 번호 힌트가 보이고, 힌트는 접근 가능한 이름에 섞이지 않는다.", async ({
		page,
	}) => {
		await openPopupFromOption(page, UNCATEGORIZED_TITLE);

		const popover = page.getByTestId("category-popover");
		const options = popover.getByRole("option");
		const hints = popover.getByTestId("category-shortcut-hint");
		const hintCount = Math.min(await options.count(), 9);
		await expect(hints).toHaveCount(hintCount);
		await expect(hints.first()).toHaveText(/^(⌥|Alt\+)1$/);

		const firstName = await options.first().getAttribute("data-category-name");
		await expect(
			popover.getByRole("option", { name: firstName ?? "", exact: true }),
		).toBeVisible();
	});

	test("Alt+숫자를 누르면 화면의 N번째 카테고리로 저장하고 팝업을 닫는다.", async ({
		page,
	}) => {
		await openPopupFromOption(page, UNCATEGORIZED_TITLE);

		const popover = page.getByTestId("category-popover");
		const options = popover.getByRole("option");
		const targetIndex = Math.min(await options.count(), 2) - 1;
		const target = options.nth(targetIndex);
		const targetName = await target.getAttribute("data-category-name");
		const targetId = (await target.getAttribute("data-value"))?.replace(
			"category-",
			"",
		);

		const patchBody = await waitForMemoPatchBody(page, () =>
			page.keyboard.press(`Alt+Digit${targetIndex + 1}`),
		);

		expect(typeof patchBody.category_id).toBe("number");
		if (targetId) expect(patchBody.category_id).toBe(Number(targetId));
		expect(targetName).toBeTruthy();
		await expect(popover).toBeHidden();
		await expect(
			page.getByText("Category changed", { exact: true }),
		).toBeVisible();
	});

	test("검색으로 좁히면 번호가 다시 매겨져 Alt+1이 첫 결과를 지정한다.", async ({
		page,
	}) => {
		await openPopupFromOption(page, UNCATEGORIZED_TITLE);

		const popover = page.getByTestId("category-popover");
		const options = popover.getByRole("option");
		const lastName = await options.last().getAttribute("data-category-name");
		await popover.getByPlaceholder("Search categories").fill(lastName ?? "");
		await expect(options.first()).toHaveAttribute(
			"data-category-name",
			lastName ?? "",
		);
		await expect(
			popover.getByTestId("category-shortcut-hint").first(),
		).toHaveText(/^(⌥|Alt\+)1$/);
		const firstId = (await options.first().getAttribute("data-value"))?.replace(
			"category-",
			"",
		);

		const patchBody = await waitForMemoPatchBody(page, () =>
			page.keyboard.press("Alt+Digit1"),
		);

		if (firstId) expect(patchBody.category_id).toBe(Number(firstId));
		await expect(popover).toBeHidden();
	});

	test("검색 결과가 없으면 Alt+1을 눌러도 저장하지 않고 팝업이 유지된다.", async ({
		page,
	}) => {
		await openPopupFromOption(page, UNCATEGORIZED_TITLE);

		const popover = page.getByTestId("category-popover");
		await popover
			.getByPlaceholder("Search categories")
			.fill("zzzz-no-such-category");
		await expect(popover.getByRole("option")).toHaveCount(1); // 만들기 항목만 남는다

		let patched = false;
		page.on("request", (request) => {
			if (request.method() === "PATCH") patched = true;
		});
		await page.keyboard.press("Alt+Digit1");
		await page.waitForTimeout(300);

		expect(patched).toBe(false);
		await expect(popover).toBeVisible();
	});

	test("없는 이름을 입력해 만들면 카테고리를 만든 뒤 그 id로 지정한다.", async ({
		page,
	}) => {
		await openPopupFromOption(page, UNCATEGORIZED_TITLE);

		const popover = page.getByTestId("category-popover");
		await popover.getByPlaceholder("Search categories").fill("Brand New");

		const patchBody = await waitForMemoPatchBody(page, () =>
			popover.getByTestId("category-create-item").click(),
		);

		const createdCategory = store
			.getAllCategories()
			.find((category) => category.name === "Brand New");
		expect(createdCategory).toBeDefined();
		expect(patchBody).toMatchObject({ category_id: createdCategory?.id });
		await expect(popover).toBeHidden();
	});

	test("카테고리 해제는 null로 저장하고, 되돌리기를 누르면 이전 카테고리로 돌아간다.", async ({
		page,
	}) => {
		await openPopupFromOption(page, CATEGORIZED_TITLE);

		const removeBody = await waitForMemoPatchBody(page, () =>
			page.getByTestId("category-remove-item").click(),
		);
		expect(removeBody).toMatchObject({ category_id: null });
		await expect(
			page.getByText("Category removed", { exact: true }),
		).toBeVisible();

		const undoBody = await waitForMemoPatchBody(page, () =>
			page.getByRole("button", { name: "Undo" }).click(),
		);
		expect(undoBody).toMatchObject({ category_id: workCategoryId });
	});

	test("편집 모달에서 Escape를 누르면 팝업만 닫히고 모달은 유지된다.", async ({
		page,
	}) => {
		const dialog = await openMemoDialog(page, UNCATEGORIZED_TITLE);

		await dialog.getByTestId("memo-option").click();
		await page.getByRole("menuitem", { name: "Change category" }).click();
		const popover = page.getByTestId("category-popover");
		await expect(popover).toBeVisible();

		await page.keyboard.press("Escape");

		await expect(popover).toBeHidden();
		await expect(dialog.getByTestId("memo-textarea")).toBeVisible();
	});

	test("편집 모달의 카테고리 배지를 누르면 목록 필터 대신 해제 항목이 있는 팝업이 열린다.", async ({
		page,
	}) => {
		const dialog = await openMemoDialog(page, CATEGORIZED_TITLE);

		await dialog.getByTestId("category-badge-button").click();

		const popover = page.getByTestId("category-popover");
		await expect(popover).toBeVisible();
		await expect(popover.getByTestId("category-remove-item")).toBeVisible();
		expect(new URL(page.url()).searchParams.get("category")).toBeNull();

		const removeBody = await waitForCategoryPatchBody(page, () =>
			popover.getByTestId("category-remove-item").click(),
		);
		expect(removeBody).toMatchObject({ category_id: null });
	});

	test("편집 모달 본문에서 #을 치면 팝업이 열리고, 고르면 #이 지워지며 카테고리가 저장된다.", async ({
		page,
	}) => {
		const dialog = await openMemoDialog(page, UNCATEGORIZED_TITLE);
		const textarea = dialog.getByTestId("memo-textarea");
		const originalText = await textarea.inputValue();

		await textarea.click();
		await textarea.evaluate((element: HTMLTextAreaElement) =>
			element.setSelectionRange(element.value.length, element.value.length),
		);
		await page.keyboard.type("#");

		const popover = page.getByTestId("category-popover");
		await expect(popover).toBeVisible();
		await expect(popover.getByPlaceholder("Search categories")).toBeFocused();
		await expect(textarea).toHaveValue(`${originalText}#`);

		await popover.getByPlaceholder("Search categories").fill("Hash Made");
		const patchBody = await waitForCategoryPatchBody(page, () =>
			popover.getByTestId("category-create-item").click(),
		);

		const createdCategory = store
			.getAllCategories()
			.find((category) => category.name === "Hash Made");
		expect(patchBody).toMatchObject({ category_id: createdCategory?.id });
		await expect(popover).toBeHidden();
		await expect(textarea).toHaveValue(originalText);
		await expect(textarea).toBeFocused();
	});

	test("편집 모달 본문 # 팝업을 Escape로 닫으면 #은 글자로 남고 본문에 포커스가 돌아온다.", async ({
		page,
	}) => {
		const dialog = await openMemoDialog(page, UNCATEGORIZED_TITLE);
		const textarea = dialog.getByTestId("memo-textarea");
		const originalText = await textarea.inputValue();

		await textarea.click();
		await textarea.evaluate((element: HTMLTextAreaElement) =>
			element.setSelectionRange(element.value.length, element.value.length),
		);
		await page.keyboard.type("#");

		const popover = page.getByTestId("category-popover");
		await expect(popover).toBeVisible();

		await page.keyboard.press("Escape");

		await expect(popover).toBeHidden();
		await expect(textarea).toHaveValue(`${originalText}#`);
		await expect(textarea).toBeFocused();
		await expect(dialog.getByTestId("memo-textarea")).toBeVisible();
	});
});
