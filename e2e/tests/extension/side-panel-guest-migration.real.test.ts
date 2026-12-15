import type { Page } from "@playwright/test";
import { expect, restoreWebAuthCookies, test } from "../fixtures/extension";
import {
	cleanupTestData,
	createCleanupClient,
	createTestNamespace,
	findSidePanelPage,
	getRunId,
	openSidePanel,
} from "../lib";

/** 패널의 로그인 창에서 로그인을 마쳤을 때 패널이 `window`에 쏘는 이벤트. useSyncLoginStatus의 PANEL_LOGIN_EVENT와 같다. */
const PANEL_LOGIN_EVENT = "web-memo:panel-login";

// 비로그인으로 시작한 뒤 테스트 안에서 로그인한다.
test.use({ reuseWebAuth: false });

/**
 * 비로그인으로 기기에 쓴 메모·하이라이트가 로그인하면 계정으로 옮겨지고 기기에서 지워진다.
 * 실제 Supabase에 쓰므로 이 테스트 전용 URL을 쓰고 afterEach에서 서버 행을 지운다.
 */
test.describe("SidePanel - 비로그인에서 로그인으로 이전", () => {
	let memoUrl: string;

	test.beforeEach(() => {
		memoUrl = createTestNamespace({
			runId: getRunId(),
			testId: test.info().testId,
		}).memoUrl("guest-migration");
	});

	test.afterEach(async () => {
		await cleanupTestData({ memoUrls: [memoUrl] });
		// 공용 정리는 메모만 지우므로, 이 테스트가 옮긴 하이라이트는 여기서 지운다.
		const client = await createCleanupClient();
		const { error } = await client
			.from("highlight")
			.delete()
			.eq("url", memoUrl);
		if (error) throw new Error(`하이라이트 삭제 실패: ${error.message}`);
	});

	test("기기에 쓴 메모와 하이라이트가 로그인하면 계정으로 옮겨지고 기기에서 사라진다", async ({
		page,
		context,
	}) => {
		await context.route("https://example.com/**", (route) =>
			route.fulfill({
				contentType: "text/html",
				body: "<h1>Guest migration test</h1>",
			}),
		);
		await page.goto(memoUrl);
		await openSidePanel(page);
		const panel = await findSidePanelPage(page);

		const guestMemoText = `기기에 쓴 메모 ${Date.now()}`;
		await panel.locator("#memo-textarea").fill(guestMemoText);
		// 저장 상태 문구는 저장 전에도 보이므로, 첫 저장 직후에만 뜨는 배너로 저장 완료를 기다린다.
		await expect(panel.getByTestId("guest-login-banner")).toBeVisible();
		await seedGuestHighlight(panel, memoUrl);

		await restoreWebAuthCookies(context);
		await panel.evaluate(
			(eventName) => window.dispatchEvent(new Event(eventName)),
			PANEL_LOGIN_EVENT,
		);

		const migrationStatus = panel.getByTestId("migration-status");
		await expect(migrationStatus).toHaveAttribute("data-phase", "done", {
			timeout: 30_000,
		});

		const client = await createCleanupClient();
		const { data: memos, error: memoError } = await client
			.from("memo")
			.select("id, memo, user_id")
			.eq("url", memoUrl);
		if (memoError) throw memoError;
		// 하이라이트 insert 트리거가 같은 페이지에 빈 메모를 더 만들지 않아야 한다.
		expect(memos).toHaveLength(1);
		expect(memos?.[0].memo).toBe(guestMemoText);

		const { data: highlights, error: highlightError } = await client
			.from("highlight")
			.select("id, exact_text")
			.eq("url", memoUrl);
		if (highlightError) throw highlightError;
		expect(highlights).toEqual([
			expect.objectContaining({ exact_text: "기기에 있던 하이라이트" }),
		]);

		await expect
			.poll(() => readDeviceItemCounts(panel))
			.toEqual({
				memos: 0,
				highlights: 0,
			});

		await migrationStatus
			.getByRole("button", { name: /^(닫기|close)$/i })
			.click();
		await expect(migrationStatus).toBeHidden();
	});
});

/** 이 기기(chrome.storage.local)에 남은 비로그인 메모·하이라이트 개수. */
const readDeviceItemCounts = (panel: Page) =>
	panel.evaluate(async () => {
		const { guestMemos, guestHighlights } = await chrome.storage.local.get([
			"guestMemos",
			"guestHighlights",
		]);
		return {
			memos: (guestMemos?.memos ?? []).length as number,
			highlights: (guestHighlights?.highlights ?? []).length as number,
		};
	});

/** 하이라이트 저장 경로는 선택·툴바 조작이 길어서 기기 저장소에 저장소 계약 모양의 행을 바로 넣는다. */
const seedGuestHighlight = (panel: Page, url: string) =>
	panel.evaluate(async (highlightUrl) => {
		const now = new Date().toISOString();
		await chrome.storage.local.set({
			guestHighlights: {
				lastId: -1,
				highlights: [
					{
						id: -1,
						user_id: "",
						url: highlightUrl,
						page_key: highlightUrl,
						title: "Guest migration test",
						favIconUrl: null,
						exact_text: "기기에 있던 하이라이트",
						prefix_text: null,
						suffix_text: null,
						text_position_start: null,
						color: "yellow",
						note: null,
						created_at: now,
						updated_at: now,
					},
				],
			},
		});
	}, url);
