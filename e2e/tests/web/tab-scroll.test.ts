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

/** 세로 스크롤이 생길 만큼의 메모 수 */
const ENOUGH_MEMOS_TO_SCROLL = 30;

/**
 * 현재 페이지에 표식을 심는다. 클라이언트 네비게이션이면 살아남고,
 * 문서를 다시 받는 하드 네비게이션이면 window가 새로 만들어져 사라진다.
 */
const markWindow = (page: Page) =>
	page.evaluate(() => {
		(window as unknown as { __navProbe?: boolean }).__navProbe = true;
	});

const isWindowMarkAlive = (page: Page) =>
	page.evaluate(
		() => (window as unknown as { __navProbe?: boolean }).__navProbe === true,
	);

/**
 * 실제 메모 목록이 그려져 문서가 스크롤 가능해질 때까지 기다린다.
 * load 이벤트는 목록 데이터 fetch를 기다리지 않는다. 문서가 아직 짧을 때 scrollTo하면
 * 0으로 잘리고 다시 적용되지 않아, 이후 scrollY를 아무리 기다려도 0에 머문다.
 * 스크롤 가능 여부만 보면 안 된다. 목록을 읽는 동안 뜨는 Suspense 스켈레톤도 문서를
 * 스크롤 가능하게 만들고, 그 뒤 목록이 마운트되면 MemoView가 탭 전환 처리로
 * window.scrollTo(0, 0)을 부른다. 그래서 실제 카드가 뜬 뒤에 스크롤한다.
 */
const waitForScrollableDocument = async (page: Page) => {
	await expect(page.locator("#memo-grid .memo-item").first()).toBeVisible();
	await expect
		.poll(() =>
			page.evaluate(() => {
				const scroller = document.scrollingElement;
				return !!scroller && scroller.scrollHeight > scroller.clientHeight + 1;
			}),
		)
		.toBe(true);
};

/**
 * 사이드바 안의 탭 링크를 찾는다.
 * 헤더에도 "My memos" 링크가 있어서 이름만으로 찾으면 둘로 잡혀 strict mode 위반이 난다.
 * 헤더 링크는 로그인 상태가 확정된 뒤에 그려지므로, 실패 여부도 타이밍에 따라 갈린다.
 */
const getSidebarLink = (page: Page, name: string) =>
	page.locator('[data-sidebar="sidebar"]').getByRole("link", { name });

test.describe("탭 이동과 스크롤 (Mocked)", () => {
	let store: MockSupabaseStore;

	test.beforeEach(async ({ page }) => {
		resetMockIds();
		store = new MockSupabaseStore();

		for (let index = 0; index < ENOUGH_MEMOS_TO_SCROLL; index++) {
			store.addMemo(createMockMemo());
		}

		await setupSupabaseMocks(page, store);

		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memos}`,
			regexp: new RegExp(PATHS.memos),
		});
	});

	test("하이라이트 페이지에도 사이드바가 보인다.", async ({ page }) => {
		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.highlights}`,
			regexp: new RegExp(PATHS.highlights),
		});

		await expect(getSidebarLink(page, "My memos")).toBeVisible();
		await expect(getSidebarLink(page, "Highlights")).toBeVisible();
	});

	test("사이드바 탭을 눌러도 문서를 다시 받지 않는다.", async ({ page }) => {
		await markWindow(page);

		await getSidebarLink(page, "Highlights").click();
		await page.waitForURL(new RegExp(PATHS.highlights));
		expect(await isWindowMarkAlive(page)).toBe(true);

		await getSidebarLink(page, "My memos").click();
		await page.waitForURL(new RegExp(`${PATHS.memos}$`));
		expect(await isWindowMarkAlive(page)).toBe(true);
	});

	test("메모 목록의 스크롤 주체는 문서 하나다.", async ({ page }) => {
		await expect(page.locator("#memo-grid")).toBeVisible();

		// 그리드와 그 조상 중 어디에도 자체 스크롤 영역이 없어야 한다.
		// scrollHeight > clientHeight는 근거가 못 된다 - overflow가 visible이어도
		// 내용이 넘치면 그렇게 되므로, 실제로 스크롤되는지는 overflow로 판정한다.
		const selfScrollingAncestors = await page
			.locator("#memo-grid")
			.evaluate((element) => {
				const found: string[] = [];
				let node: Element | null = element;

				while (node && node !== document.body) {
					const { overflowY } = getComputedStyle(node);
					const scrolls =
						(overflowY === "auto" || overflowY === "scroll") &&
						node.scrollHeight > node.clientHeight + 1;
					if (scrolls) {
						found.push(node.id || node.className || node.tagName);
					}
					node = node.parentElement;
				}

				return found;
			});
		expect(selfScrollingAncestors).toEqual([]);

		// 대신 문서가 스크롤된다.
		const documentScrolls = await page.evaluate(() => {
			const scroller = document.scrollingElement;
			return !!scroller && scroller.scrollHeight > scroller.clientHeight + 1;
		});
		expect(documentScrolls).toBe(true);
	});

	test("스크롤을 내린 뒤 다른 탭으로 가면 맨 위에서 시작한다.", async ({
		page,
	}) => {
		await waitForScrollableDocument(page);
		await page.mouse.move(640, 400);
		await page.mouse.wheel(0, 600);
		await expect
			.poll(() => page.evaluate(() => window.scrollY))
			.toBeGreaterThan(0);

		await page
			.getByRole("navigation", { name: "Memo type" })
			.getByRole("link", { name: "Wishlist" })
			.click();
		await page.waitForURL(new RegExp(`${PATHS.memosWish}$`));

		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
	});

	test("하이라이트로 갔다 메모로 돌아와도 스크롤이 맨 위다.", async ({
		page,
	}) => {
		await waitForScrollableDocument(page);
		await page.mouse.move(640, 400);
		await page.mouse.wheel(0, 600);
		// 스크롤이 실제로 내려간 뒤에 떠나야, 맨 위 복귀 단언이 의미를 갖는다.
		await expect
			.poll(() => page.evaluate(() => window.scrollY))
			.toBeGreaterThan(0);

		await getSidebarLink(page, "Highlights").click();
		await page.waitForURL(new RegExp(PATHS.highlights));

		await getSidebarLink(page, "My memos").click();
		await page.waitForURL(new RegExp(`${PATHS.memos}$`));

		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
	});
});
