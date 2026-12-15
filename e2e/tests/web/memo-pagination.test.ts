import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { gotoSafely, LANGUAGE } from "../lib";
import {
	createMockHighlight,
	createMockMemo,
	MockSupabaseStore,
	resetMockIds,
	setupSupabaseMocks,
} from "../lib/mocks";

/** 앱의 한 장 크기(memosInfiniteQueryOptions의 PAGE_SIZE). */
const PAGE_SIZE = 20;
const SEEDED_COUNT = 25;

test.describe("메모 무한 스크롤 (Mocked)", () => {
	let store: MockSupabaseStore;
	let auxiliaryRequests: URL[];
	test.beforeEach(async ({ page }) => {
		resetMockIds();
		store = new MockSupabaseStore();
		auxiliaryRequests = [];

		for (let order = 1; order <= SEEDED_COUNT; order++) {
			store.addMemo(
				createMockMemo({
					title: `메모 ${String(order).padStart(2, "0")}`,
					memo: `본문 ${order}`,
				}),
			);
		}

		await setupSupabaseMocks(page, store);
		page.on("request", (request) => {
			const url = new URL(request.url());
			if (
				url.pathname.endsWith("/highlight") ||
				url.pathname.endsWith("/highlight_memo_source")
			) {
				auxiliaryRequests.push(url);
			}
		});

		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memos}`,
			regexp: new RegExp(PATHS.memos),
		});
	});

	test("첫 화면에는 한 장만 그리고, 총 개수는 전체를 보여준다.", async ({
		page,
	}) => {
		await expect(page.getByText(`${SEEDED_COUNT} memos`)).toBeVisible();
		await expect(page.locator(".memo-item")).toHaveCount(PAGE_SIZE);
		await expect(
			page.locator(".memo-item", { hasText: "메모 25" }),
		).toHaveCount(0);
	});

	test("끝까지 스크롤하면 다음 장이 이어 붙고, 같은 메모가 반복되지 않는다.", async ({
		page,
	}) => {
		await expect(page.locator(".memo-item")).toHaveCount(PAGE_SIZE);

		// 다음 장은 목록 끝이 화면에 들어와야 불린다. 한 번 굴려서 끝에 닿지 않을 수 있으므로
		// 굴릴 때마다 개수를 다시 보고, 다음 장이 붙을 때까지 반복한다.
		await page.mouse.move(640, 400);
		await expect
			.poll(async () => {
				await page.mouse.wheel(0, 2000);

				return page.locator(".memo-item").count();
			})
			.toBeGreaterThan(PAGE_SIZE);

		await expect(page.locator(".memo-item")).toHaveCount(SEEDED_COUNT);
		await expect(
			page.locator(".memo-item", { hasText: "메모 25" }),
		).toHaveCount(1);
		await expect(
			page.locator(".memo-item", { hasText: "메모 01" }),
		).toHaveCount(1);
	});

	test("추가 페이지의 보조 조회는 첫 페이지 범위를 다시 요청하지 않는다.", async ({
		page,
	}) => {
		const highlightRequests = () =>
			auxiliaryRequests.filter((url) => url.pathname.endsWith("/highlight"));
		const sourceRequests = () =>
			auxiliaryRequests.filter((url) =>
				url.pathname.endsWith("/highlight_memo_source"),
			);
		const parseInFilter = (url: URL, column: string) => {
			const filter = url.searchParams.get(column);
			expect(filter).toMatch(/^in\.\(.*\)$/);
			return filter?.slice(4, -1).split(",") ?? [];
		};

		await expect(page.locator(".memo-item")).toHaveCount(PAGE_SIZE);
		await expect.poll(() => highlightRequests().length).toBe(1);
		await expect.poll(() => sourceRequests().length).toBe(1);
		await expect
			.poll(async () => {
				await page.mouse.wheel(0, 2000);
				return page.locator(".memo-item").count();
			})
			.toBe(SEEDED_COUNT);
		await expect.poll(() => highlightRequests().length).toBe(2);
		await expect.poll(() => sourceRequests().length).toBe(2);
		const memos = store.getAllMemos();
		for (const [index, batch] of [
			memos.slice(0, PAGE_SIZE),
			memos.slice(PAGE_SIZE),
		].entries()) {
			const pageKeys = parseInFilter(highlightRequests()[index], "page_key");
			expect(pageKeys).toHaveLength(batch.length + 1);
			expect(new Set(pageKeys)).toEqual(
				new Set([...batch.map((memo) => memo.page_key), ""]),
			);
			const memoIds = parseInFilter(sourceRequests()[index], "memo_id");
			expect(memoIds).toHaveLength(batch.length);
			expect(new Set(memoIds)).toEqual(
				new Set(batch.map((memo) => String(memo.id))),
			);
		}

		const firstCard = page.locator(".memo-item").first();
		const memoId = Number(await firstCard.getAttribute("id"));
		const memo = store.getAllMemos().find((item) => item.id === memoId);
		if (!memo) throw new Error("첫 메모가 목 저장소에 없습니다");
		const highlight = store.addHighlight(
			createMockHighlight({ url: memo.url, exact_text: "Refreshed source" }),
		);
		store.addHighlightMemoSource({
			memo_id: memoId,
			highlight_id: highlight.id,
			user_id: highlight.user_id,
			exact_text: highlight.exact_text,
			url: highlight.url,
			prefix_text: highlight.prefix_text,
			suffix_text: highlight.suffix_text,
			text_position_start: highlight.text_position_start,
			color: highlight.color,
		});
		await page.locator("#refresh").click();
		await expect(firstCard.getByText("Refreshed source")).toBeVisible();
	});
});

test.describe("날짜별 메모 그리드 페이지 연결 (Mocked)", () => {
	test.beforeEach(async ({ page }) => {
		resetMockIds();
		const store = new MockSupabaseStore();
		const sharedCreatedAt = new Date(2026, 0, 11, 23, 30).toISOString();

		for (let order = 1; order <= 21; order++) {
			let memoContent = `Test memo content ${order}`;
			if (order === 20) {
				memoContent = "";
			}
			if (order === 19) {
				memoContent = "긴 본문 ".repeat(30);
			}

			store.addMemo(
				createMockMemo({
					title: `같은 시각 메모 ${String(order).padStart(2, "0")}`,
					memo: memoContent,
					created_at: sharedCreatedAt,
				}),
			);
		}

		store.addMemo(
			createMockMemo({
				title: "같은 현지 날짜의 이른 메모",
				created_at: new Date(2026, 0, 11, 0, 30).toISOString(),
			}),
		);

		for (let order = 1; order <= 4; order++) {
			store.addMemo(
				createMockMemo({
					title: `전날 메모 ${order}`,
					created_at: new Date(2026, 0, 10, 12, order).toISOString(),
				}),
			);
		}

		await setupSupabaseMocks(page, store);
		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memos}?view=list`,
			regexp: /\/memos\?view=list/,
		});
	});

	test("다음 장을 이어 읽어 같은 현지 날짜를 하나로 묶고 메모를 중복 없이 보여준다.", async ({
		page,
	}) => {
		const memoRows = page.getByTestId("memo-list-item");
		const dateGroups = page.getByTestId("memo-date-group");

		await expect(page.getByText("26 memos")).toBeVisible();
		await expect(memoRows).toHaveCount(PAGE_SIZE);
		await expect(dateGroups).toHaveCount(1);

		await page
			.getByRole("button", { name: "Load more" })
			.scrollIntoViewIfNeeded();

		await expect(memoRows).toHaveCount(26);
		await expect(dateGroups).toHaveCount(2);
		await expect(dateGroups.first().getByTestId("memo-list-item")).toHaveCount(
			22,
		);
		await expect(dateGroups.last().getByTestId("memo-list-item")).toHaveCount(
			4,
		);
		await expect(dateGroups.first().getByTestId("memo-date-grid")).toHaveCount(
			1,
		);
		await expect(dateGroups.last().getByTestId("memo-date-grid")).toHaveCount(
			1,
		);
		await expect(dateGroups.first().locator("h2 time")).toHaveCount(1);
		const memoTitles = await memoRows
			.getByTestId("memo-title")
			.allTextContents();
		expect(new Set(memoTitles).size).toBe(26);
		await expect(
			page.getByTestId("memo-title").filter({ hasText: "같은 시각 메모 01" }),
		).toHaveCount(1);
		await expect(
			page.getByTestId("memo-title").filter({ hasText: "같은 시각 메모 21" }),
		).toHaveCount(1);

		await page.setViewportSize({ width: 1440, height: 900 });
		await dateGroups.first().locator("h2").scrollIntoViewIfNeeded();
		await page.setViewportSize({ width: 390, height: 844 });
		await dateGroups.first().locator("h2").scrollIntoViewIfNeeded();
		await expect(dateGroups.first().locator("h2")).toBeInViewport();
		await expect
			.poll(async () => {
				const firstGroup = await dateGroups.first().boundingBox();
				const secondGroup = await dateGroups.last().boundingBox();

				return Boolean(
					firstGroup &&
						secondGroup &&
						secondGroup.y >= firstGroup.y + firstGroup.height - 1,
				);
			})
			.toBe(true);
	});

	test("넓은 화면에서는 짧은 카드 아래로 이어지고 좁은 화면에서는 한 열로 배치된다.", async ({
		page,
	}) => {
		const cards = page
			.getByTestId("memo-date-grid")
			.first()
			.getByTestId("memo-list-item");
		await expect(cards.nth(3)).toBeVisible();

		await page.setViewportSize({ width: 1440, height: 900 });
		await expect
			.poll(async () => {
				const thirdCard = await cards.nth(2).boundingBox();
				const fourthCard = await cards.nth(3).boundingBox();

				return Boolean(
					thirdCard &&
						fourthCard &&
						fourthCard.y < thirdCard.y + thirdCard.height,
				);
			})
			.toBe(true);
		const wideFirstCard = await cards.nth(0).boundingBox();
		const wideSecondCard = await cards.nth(1).boundingBox();
		expect(wideFirstCard).not.toBeNull();
		expect(wideSecondCard).not.toBeNull();
		expect(wideSecondCard?.y).toBeCloseTo(wideFirstCard?.y ?? 0, 0);
		expect(wideSecondCard?.x).toBeGreaterThan(wideFirstCard?.x ?? 0);

		await page.setViewportSize({ width: 390, height: 844 });
		await expect
			.poll(async () => {
				const firstCard = await cards.nth(0).boundingBox();
				const secondCard = await cards.nth(1).boundingBox();

				return Boolean(firstCard && secondCard && secondCard.y > firstCard.y);
			})
			.toBe(true);
		const narrowFirstCard = await cards.nth(0).boundingBox();
		const narrowSecondCard = await cards.nth(1).boundingBox();
		expect(narrowFirstCard).not.toBeNull();
		expect(narrowSecondCard).not.toBeNull();
		expect(narrowSecondCard?.x).toBeCloseTo(narrowFirstCard?.x ?? 0, 0);
		expect(narrowSecondCard?.y).toBeGreaterThan(narrowFirstCard?.y ?? 0);
		const horizontalOverflow = await page.evaluate(
			() =>
				document.documentElement.scrollWidth -
				document.documentElement.clientWidth,
		);
		expect(horizontalOverflow).toBeLessThanOrEqual(1);
	});

	test("날짜 rail은 데스크톱에서 카드와 같은 행에 놓이고 모바일에서는 카드 위에 놓인다.", async ({
		page,
	}) => {
		const firstDateGroup = page.getByTestId("memo-date-group").first();
		const dateLabel = firstDateGroup.getByTestId("memo-date-label");
		const dateGrid = firstDateGroup.getByTestId("memo-date-grid");
		const firstCard = firstDateGroup.getByTestId("memo-list-item").first();

		await page.setViewportSize({ width: 1440, height: 900 });
		await expect(dateLabel).toBeVisible();
		await expect(dateGrid).toBeVisible();
		await expect(firstCard).toBeVisible();
		await expect
			.poll(async () => {
				const labelBox = await dateLabel.boundingBox();
				const gridBox = await dateGrid.boundingBox();

				return Boolean(
					labelBox &&
						gridBox &&
						labelBox.y < gridBox.y + gridBox.height &&
						labelBox.y + labelBox.height > gridBox.y &&
						labelBox.x < gridBox.x,
				);
			})
			.toBe(true);

		await page.setViewportSize({ width: 390, height: 844 });
		await expect
			.poll(async () => {
				const labelBox = await dateLabel.boundingBox();
				const gridBox = await dateGrid.boundingBox();

				return Boolean(
					labelBox &&
						gridBox &&
						labelBox.y + labelBox.height <= gridBox.y + 1 &&
						Math.abs(labelBox.x - gridBox.x) < 24,
				);
			})
			.toBe(true);
	});

	test("원문 링크와 카드에 Enter를 누르면 각각 원문과 메모 상세가 열린다.", async ({
		page,
	}) => {
		const dateCard = page
			.getByTestId("memo-date-grid")
			.locator(".memo-item[id='21']");
		await expect(dateCard).toHaveAttribute("role", "button");
		await expect(dateCard.getByTestId("memo-title")).toHaveText(
			"같은 시각 메모 21",
		);
		await expect(dateCard.getByText("Test memo content 21")).toBeVisible();
		const sourceLink = dateCard.getByRole("link", {
			name: /같은 시각 메모 21/,
		});
		const [sourcePage] = await Promise.all([
			page.waitForEvent("popup"),
			sourceLink.press("Enter"),
		]);
		await expect(sourcePage).toHaveURL("https://example.com/page-21");
		await sourcePage.close();
		await expect(page).toHaveURL(/\?view=list$/);

		await dateCard.focus();
		await page.keyboard.press("Enter");

		await expect(page).toHaveURL(/\?view=list&id=21/);
		await expect(page.getByTestId("memo-textarea")).toHaveValue(
			"Test memo content 21",
		);
	});

	test("날짜별 보기와 일반 카드에서 같은 제목과 본문을 표시한다.", async ({
		page,
	}) => {
		const dateCard = page
			.getByTestId("memo-date-grid")
			.locator(".memo-item[id='2']");
		await expect(dateCard.getByTestId("memo-title")).toHaveText(
			"같은 시각 메모 02",
		);
		await expect(dateCard.getByText("Test memo content 2")).toBeVisible();

		await page.getByRole("button", { name: "Grid view" }).click();
		const regularCard = page.locator("#memo-grid .memo-item[id='2']");
		await expect(regularCard.getByTestId("memo-title")).toHaveText(
			"같은 시각 메모 02",
		);
		await expect(regularCard.getByText("Test memo content 2")).toBeVisible();
	});

	test("날짜별 보기에서 검색해도 기존 검색 조건으로 메모를 걸러낸다.", async ({
		page,
	}) => {
		await page.getByPlaceholder("Search memos").fill("전날 메모 1");

		await expect(page.getByTestId("memo-list-item")).toHaveCount(1);
		await expect(page.getByText("1 memos")).toBeVisible();
		await expect(
			page.getByTestId("memo-title").filter({ hasText: "전날 메모 1" }),
		).toBeVisible();

		await page.getByPlaceholder("Search memos").fill("존재하지 않는 메모");
		await expect(page.getByTestId("memo-list-item")).toHaveCount(0);
		await page.getByPlaceholder("Search memos").fill("");
		await expect(page.getByTestId("memo-list-item")).toHaveCount(PAGE_SIZE);
	});
});

test.describe("메모 정렬 선택 (Mocked)", () => {
	let store: MockSupabaseStore;
	test.beforeEach(async ({ page }) => {
		resetMockIds();
		store = new MockSupabaseStore();
		const updatedAt = new Date(2026, 0, 20, 12, 0).toISOString();

		// 작성일은 서로 다른 날이지만 수정일은 같은 날이다.
		for (let day = 1; day <= 3; day++) {
			store.addMemo(
				createMockMemo({
					title: `정렬 메모 ${day}`,
					created_at: new Date(2026, 0, day, 12, 0).toISOString(),
					updated_at: updatedAt,
				}),
			);
		}

		await setupSupabaseMocks(page, store);
	});

	test("정렬을 고르면 URL의 sort만 바뀌고 보기는 유지된다.", async ({
		page,
	}) => {
		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memos}?view=list`,
			regexp: /\/memos\?view=list/,
		});
		const sortSelect = page.getByRole("combobox", { name: "Sort by" });
		await expect(sortSelect).toHaveText("Date created");

		await sortSelect.click();
		await page.getByRole("option", { name: "Last modified" }).click();

		await expect(page).toHaveURL(/sort=updated_at/);
		await expect(page).toHaveURL(/view=list/);
		await expect(sortSelect).toHaveText("Last modified");
	});

	test("?sort=created_at로 열고 새로고침해도 정렬이 유지된다.", async ({
		page,
	}) => {
		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memos}?sort=created_at`,
			regexp: /\/memos\?sort=created_at/,
		});
		const sortSelect = page.getByRole("combobox", { name: "Sort by" });
		await expect(sortSelect).toHaveText("Date created");

		await page.reload();

		await expect(page).toHaveURL(/sort=created_at/);
		await expect(sortSelect).toHaveText("Date created");
		await expect(page.getByTestId("memo-title").first()).toHaveText(
			"정렬 메모 3",
		);
	});

	test("날짜별 보기를 수정순으로 보면 같은 날짜 묶음 헤더가 중복되지 않는다.", async ({
		page,
	}) => {
		await gotoSafely({
			page,
			url: `${LANGUAGE}${PATHS.memos}?view=list&sort=updated_at`,
			regexp: /\/memos\?view=list&sort=updated_at/,
		});

		await expect(page.getByTestId("memo-list-item")).toHaveCount(3);
		await expect(page.getByTestId("memo-date-group")).toHaveCount(1);
		await expect(page.getByTestId("memo-date-label")).toHaveCount(1);
	});
});
