import type { BrowserContext, Page } from "@playwright/test";
import { SUPABASE } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/extension";
import {
	findSidePanelPage,
	login,
	openSidePanel,
	skipGuide,
	waitForSidePanelMemoQuery,
} from "../lib";
import { MockSupabaseStore, setupSupabaseMocks } from "../lib/mocks";

const LIMIT_URL = "https://example.com/memo-limit";
const REMAINING_URL = "https://example.com/memo-limit-remaining";

/** 구독 조회 응답. 보유 수만 바꿔 쓴다. */
const buildSubscription = (memoCount: number) => ({
	plan: "free",
	status: "free",
	paidThrough: null,
	nextBillingAt: null,
	cancelAtPeriodEnd: false,
	memoCount,
	memoLimit: 50,
	memoLimitGraceUntil: null,
	aiUsed: 0,
	aiLimit: 0,
	aiAvailable: true,
	aiFreeUsed: 0,
	aiFreeLimit: 10,
	aiResetAt: "2099-01-01T00:00:00+09:00",
	cardMasked: null,
});

/** 구독 조회를 보유 수를 읽어 가는 함수로 고정한다. */
const mockSubscription = async (
	context: BrowserContext,
	getMemoCount: () => number,
) => {
	await context.route("**/api/billing/subscription", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify(buildSubscription(getMemoCount())),
		}),
	);
};

const openPanelOnPage = async ({
	page,
	context,
	store,
	url,
}: {
	page: Page;
	context: BrowserContext;
	store: MockSupabaseStore;
	url: string;
}) => {
	await setupSupabaseMocks(page, store);
	await context.route("https://example.com/**", (route) =>
		route.fulfill({ contentType: "text/html", body: "<h1>Memo limit</h1>" }),
	);
	await login(page);
	await skipGuide(page);
	await openSidePanel(page);
	const panel = await findSidePanelPage(page);
	const memoQueryResponse = waitForSidePanelMemoQuery({
		sidePanelPage: panel,
		url,
	});
	await page.goto(url);
	await memoQueryResponse;
	const textarea = panel.locator("#memo-textarea");
	await expect(textarea).toHaveValue("");
	await expect(textarea).toBeEditable();

	return { panel, textarea };
};

test.describe("사이드 패널 - 무료 메모 저장 한도", () => {
	test("한도 거절(402)이면 작성문을 이 기기에 보관하고 안내하며 이후 입력은 서버로 보내지 않는다", async ({
		page,
		context,
	}) => {
		test.setTimeout(120_000);
		const store = new MockSupabaseStore();
		let memoCount = 50;
		await mockSubscription(context, () => memoCount);
		const { panel, textarea } = await openPanelOnPage({
			page,
			context,
			store,
			url: LIMIT_URL,
		});

		let isLimited = true;
		let insertCount = 0;
		await context.route(`${SUPABASE.url}/rest/v1/memo**`, async (route) => {
			if (route.request().method() !== "POST") {
				await route.fallback();
				return;
			}
			insertCount += 1;
			if (isLimited) {
				await route.fulfill({
					status: 402,
					contentType: "application/json",
					body: JSON.stringify({
						code: "PT402",
						message: "MEMO_LIMIT",
						hint: "limit=50",
						details: null,
					}),
				});
				return;
			}
			await route.fallback();
		});

		const draft = "한도에 걸려도 남는 새 메모";
		await textarea.fill(draft);

		// 실패가 아니라 "기기에만 보관됨"과 muted 안내로 알린다. 입력은 그대로 남는다.
		await expect(
			panel.locator('[data-save-status="memoLimited"]'),
		).toBeVisible();
		await expect(panel.getByTestId("memo-limit-notice")).toBeVisible();
		await expect(panel.locator('[data-save-status="failed"]')).toHaveCount(0);
		await expect(textarea).toHaveValue(draft);
		expect(insertCount).toBe(1);
		expect(
			store.getAllMemos().filter((memo) => memo.url === LIMIT_URL),
		).toHaveLength(0);

		// 보류 중 더 쓴 내용은 서버를 다시 부르지 않고 로컬 초안만 갱신한다.
		await textarea.fill(`${draft} 이어서`);
		await expect(
			panel.locator('[data-save-status="memoLimited"]'),
		).toBeVisible();
		expect(insertCount).toBe(1);

		// 구독하거나 휴지통을 비워 한도가 풀리면(새로 조회한 보유 수가 여유를 말하면) 초안을 저장한다.
		isLimited = false;
		memoCount = 10;
		await expect
			.poll(() => store.getMemoByUrl(LIMIT_URL)?.memo, { timeout: 90_000 })
			.toBe(`${draft} 이어서`);
		await expect(panel.getByTestId("memo-limit-notice")).toHaveCount(0);
	});

	test("보유 45개 이상이면 남은 저장 개수를 알린다", async ({
		page,
		context,
	}) => {
		const store = new MockSupabaseStore();
		await mockSubscription(context, () => 46);
		const { panel } = await openPanelOnPage({
			page,
			context,
			store,
			url: REMAINING_URL,
		});
		const remaining = await panel.evaluate(() =>
			chrome.i18n.getMessage("memo_limit_remaining", ["4"]),
		);

		await expect(panel.getByTestId("memo-remaining-count")).toHaveText(
			remaining,
		);
	});

	test("구독 조회에 실패하면 남은 개수 안내만 생략한다", async ({
		page,
		context,
	}) => {
		const store = new MockSupabaseStore();
		await context.route("**/api/billing/subscription", (route) =>
			route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({ code: "SUBSCRIPTION_UNAVAILABLE" }),
			}),
		);
		const { panel, textarea } = await openPanelOnPage({
			page,
			context,
			store,
			url: REMAINING_URL,
		});

		await textarea.fill("조회 실패에도 저장은 정상");

		await expect(panel.locator('[data-save-status="saved"]')).toBeVisible();
		await expect(panel.getByTestId("memo-remaining-count")).toHaveCount(0);
	});
});
