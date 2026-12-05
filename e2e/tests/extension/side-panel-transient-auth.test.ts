import type { BrowserContext } from "@playwright/test";
import { expect, test } from "../fixtures/extension";
import { findSidePanelPage, login, openSidePanel, skipGuide } from "../lib";
import {
	createMockMemo,
	MockSupabaseStore,
	setupSupabaseMocks,
} from "../lib/mocks";

const AUTH_USER_URL = "**/auth/v1/user**";
const TRANSIENT_AUTH_URL = "https://example.com/transient-auth";
const LOGIN_INTRO = /Take notes while you read|읽으면서 바로 메모하세요/;
const NETWORK_UNAVAILABLE = /You're offline|인터넷에 연결되어 있지 않아요/;
/** 재시도(최대 3회, 1·2·4초 백오프)가 끝나고 안내가 그려질 때까지의 여유 */
const RETRY_EXHAUSTED_TIMEOUT = 20_000;
/** 최초 1회 + 재시도 3회 */
const MAX_USER_REQUESTS_PER_REFETCH = 4;
/** 재시도 백오프(1+2+4초)가 모두 끝난 뒤의 요청 수를 세기 위한 대기 */
const RETRY_BACKOFF_SETTLE_MS = 9_000;

/** 오프라인→온라인 전환으로 패널의 사용자 재조회(`online` 신호)를 일으킨다. */
const triggerUserRefetch = async (context: BrowserContext) => {
	await context.setOffline(true);
	await context.setOffline(false);
};

/**
 * 인증 서버의 일시 오류(5xx)·거부(4xx)가 패널 화면에 어떻게 보이는지 확인한다.
 * @description 일시 오류는 로그아웃이 아니므로 로그인 화면을 그리면 안 된다. 거부만 로그인 화면이다.
 */
test("사용자 확인이 5xx여도 이미 열린 메모 화면은 유지된다", async ({
	page,
	context,
}) => {
	const store = new MockSupabaseStore();
	store.addMemo(
		createMockMemo({ url: TRANSIENT_AUTH_URL, memo: "열려 있던 메모" }),
	);
	await setupSupabaseMocks(page, store);

	await login(page);
	await skipGuide(page);
	await openSidePanel(page);
	const sidePanelPage = await findSidePanelPage(page);

	await page.goto(TRANSIENT_AUTH_URL);
	await expect(sidePanelPage.locator("#memo-textarea")).toHaveValue(
		"열려 있던 메모",
	);

	let userRequestCount = 0;
	await context.route(AUTH_USER_URL, async (route) => {
		userRequestCount += 1;
		await route.fulfill({
			status: 500,
			contentType: "application/json",
			body: JSON.stringify({ message: "server error" }),
		});
	});

	await triggerUserRefetch(context);
	await expect.poll(() => userRequestCount).toBeGreaterThan(0);

	await expect(sidePanelPage.getByText(LOGIN_INTRO)).toBeHidden();
	await expect(sidePanelPage.locator("#memo-textarea")).toHaveValue(
		"열려 있던 메모",
	);

	// online 신호 한 번에 재시도 체인이 겹쳐 돌면 요청이 4회를 넘는다.
	await sidePanelPage.waitForTimeout(RETRY_BACKOFF_SETTLE_MS);
	expect(userRequestCount).toBeLessThanOrEqual(MAX_USER_REQUESTS_PER_REFETCH);
});

test("사용자 확인이 401로 거부되면 로그인 화면을 보여준다", async ({
	page,
	context,
}) => {
	const store = new MockSupabaseStore();
	await setupSupabaseMocks(page, store);

	await login(page);
	await skipGuide(page);
	await openSidePanel(page);
	const sidePanelPage = await findSidePanelPage(page);

	await context.route(AUTH_USER_URL, async (route) => {
		await route.fulfill({
			status: 401,
			contentType: "application/json",
			body: JSON.stringify({
				code: 401,
				error_code: "bad_jwt",
				msg: "invalid JWT",
			}),
		});
	});

	await triggerUserRefetch(context);

	await expect(sidePanelPage.getByText(LOGIN_INTRO)).toBeVisible();
});

test("이전 데이터 없이 사용자 확인이 5xx면 재시도 뒤 로그인 화면 대신 네트워크 안내를 보여준다", async ({
	page,
	context,
}) => {
	const store = new MockSupabaseStore();
	await setupSupabaseMocks(page, store);

	await login(page);
	await skipGuide(page);
	await context.route(AUTH_USER_URL, async (route) => {
		await route.fulfill({
			status: 500,
			contentType: "application/json",
			body: JSON.stringify({ message: "server error" }),
		});
	});
	await openSidePanel(page);

	await expect
		.poll(() => context.pages().some((p) => p.url().includes("side-panel")), {
			timeout: 10_000,
		})
		.toBe(true);
	const sidePanelPage = context
		.pages()
		.find((p) => p.url().includes("side-panel"));
	if (!sidePanelPage) throw new Error("사이드 패널을 찾지 못했습니다");

	await expect(sidePanelPage.getByText(NETWORK_UNAVAILABLE)).toBeVisible({
		timeout: RETRY_EXHAUSTED_TIMEOUT,
	});
	await expect(sidePanelPage.getByText(LOGIN_INTRO)).toBeHidden();
});
