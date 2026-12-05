import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/extension";
import { LANGUAGE } from "../lib";
import { MockSupabaseStore, setupSupabaseMocks } from "../lib/mocks";

// 가이드 문구의 단축키는 웹이 브라우저 OS(isMac)로 고른다. 테스트 브라우저는 이 프로세스와 같은 OS에서 돈다.
const isMacOS = process.platform === "darwin";

// 로그인과 첫 방문 가이드를 검증하므로 인증 재사용과 가이드 완료 표시를 모두 끈다.
test.use({ reuseWebAuth: false, skipInitialGuide: false });

async function clearGuideLocalStorage(page: import("@playwright/test").Page) {
	await page.evaluate(() => {
		localStorage.removeItem("guide");
		localStorage.removeItem("guideDismissed");
		localStorage.removeItem("installGuideVisited");
	});
}

test.describe.configure({ mode: "parallel" });
test.describe("가이드 기능", () => {
	test.beforeEach(async ({ page }) => {
		// 가이드는 메모가 없어도 뜬다. 로그인 뒤 메모 화면이 실서버를 읽지 않도록 빈 목 저장소를 씌운다.
		await setupSupabaseMocks(page, new MockSupabaseStore());
	});

	test("메모 페이지 최초 접속시, 가이드를 볼 수 있다.", async ({ page }) => {
		// Navigate to login page first and clear localStorage
		await page.goto(`/${LANGUAGE}${PATHS.login}`);
		await clearGuideLocalStorage(page);

		// Now login - this will redirect to memos page
		await page.getByTestId("test-login-button").click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}`));
		await page.getByRole("button", { name: "View guide" }).click();

		// Wait for guide to initialize (depends on extension manifest loading)
		await page
			.locator("#driver-popover-description")
			.waitFor({ state: "visible", timeout: 15000 });
		await expect(page.locator("#driver-popover-description")).toHaveText(
			`Ready to start? Press '${isMacOS ? "Option" : "Alt"} + S' to open the side panel.`,
		);
	});

	test("다음 버튼을 클릭하면, 다음 가이드 페이지로 이동한다.", async ({
		page,
	}) => {
		// Navigate to login page first and clear localStorage
		await page.goto(`/${LANGUAGE}${PATHS.login}`);
		await clearGuideLocalStorage(page);

		// Login to get to memos page
		await page.getByTestId("test-login-button").click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}`));
		await page.getByRole("button", { name: "View guide" }).click();

		// Wait for guide to initialize on step 1
		await page
			.locator("#driver-popover-description")
			.waitFor({ state: "visible", timeout: 15000 });

		// Click next button to advance to step 2
		await page.locator(".driver-popover-next-btn").click();

		// Verify we're on step 2 (toHaveText가 단계 전환을 기다린다)
		await expect(page.locator("#driver-popover-description")).toHaveText(
			"Great! Now you can write memos. Don't worry, they save automatically.",
		);
	});

	test("설치 가이드 경유 후에는 저장 단계까지만 안내한다.", async ({
		page,
	}) => {
		await page.goto(`/${LANGUAGE}${PATHS.login}`);
		await clearGuideLocalStorage(page);
		await page.evaluate(() => {
			localStorage.setItem("installGuideVisited", "1");
		});

		await page.getByTestId("test-login-button").click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}`));
		await page.getByRole("button", { name: "View guide" }).click();
		await expect(page.locator("#driver-popover-description")).toContainText(
			"Ready to start?",
		);

		await page.locator(".driver-popover-next-btn").click();
		await expect(page.locator("#driver-popover-description")).toHaveText(
			"Great! Now you can write memos. Don't worry, they save automatically.",
		);
		await page.locator(".driver-popover-next-btn").click();
		await expect(page.locator("#driver-popover-content")).toBeHidden();
		await expect
			.poll(() =>
				page.evaluate(() => ({
					completed: localStorage.getItem("guide"),
					dismissed: localStorage.getItem("guideDismissed"),
				})),
			)
			.toEqual({ completed: "true", dismissed: null });
		await page.reload();
		await expect(
			page.getByText("Go to a page you want to remember"),
		).toBeVisible();
		await expect(page.getByRole("button", { name: "View guide" })).toHaveCount(
			0,
		);
	});

	test("처음에는 가이드를 자동으로 열지 않고 선택을 기다린다.", async ({
		page,
	}) => {
		await page.goto(`/${LANGUAGE}${PATHS.login}`);
		await clearGuideLocalStorage(page);
		await page.getByTestId("test-login-button").click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}`));
		await expect(
			page.getByRole("button", { name: "View guide" }),
		).toBeVisible();
		await expect(page.locator("#driver-popover-content")).toHaveCount(0);
		await expect(
			page.getByText("Go to a page you want to remember"),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: "Learn How to Use" }),
		).toBeVisible();
	});

	test("건너뛰면 완료 기록 없이 재방문에서도 권유하지 않는다.", async ({
		page,
	}) => {
		await page.goto(`/${LANGUAGE}${PATHS.login}`);
		await clearGuideLocalStorage(page);
		await page.getByTestId("test-login-button").click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}`));
		await page.getByRole("button", { name: "Skip for now" }).click();
		await expect(page.getByRole("button", { name: "View guide" })).toHaveCount(
			0,
		);
		await expect
			.poll(() =>
				page.evaluate(() => ({
					completed: localStorage.getItem("guide"),
					dismissed: localStorage.getItem("guideDismissed"),
				})),
			)
			.toEqual({ completed: null, dismissed: "true" });
		await page.reload();
		await expect(
			page.getByText("Go to a page you want to remember"),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: "Learn How to Use" }),
		).toBeVisible();
		await expect(page.getByRole("button", { name: "View guide" })).toHaveCount(
			0,
		);
		await expect(page.locator("#driver-popover-content")).toHaveCount(0);
	});

	test("가이드 중간의 그만 보기와 Escape는 완료로 기록하지 않는다.", async ({
		page,
	}) => {
		await page.goto(`/${LANGUAGE}${PATHS.login}`);
		await clearGuideLocalStorage(page);
		await page.getByTestId("test-login-button").click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}`));
		await page.getByRole("button", { name: "View guide" }).click();
		await page.getByRole("button", { name: "Stop guide" }).click();
		await expect(page.locator("#driver-popover-content")).toBeHidden();
		await expect
			.poll(() => page.evaluate(() => localStorage.getItem("guideDismissed")))
			.toBe("true");
		await expect(
			await page.evaluate(() => localStorage.getItem("guide")),
		).toBeNull();

		await page.evaluate(() => localStorage.removeItem("guideDismissed"));
		await page.reload();
		await expect(
			page.getByRole("button", { name: "View guide" }),
		).toBeVisible();
		await page.getByRole("button", { name: "View guide" }).click();
		await page.keyboard.press("Escape");
		await expect(page.locator("#driver-popover-content")).toBeHidden();
		await expect
			.poll(() => page.evaluate(() => localStorage.getItem("guideDismissed")))
			.toBe("true");
		await expect(
			await page.evaluate(() => localStorage.getItem("guide")),
		).toBeNull();
		await page.reload();
		await expect(
			page.getByText("Go to a page you want to remember"),
		).toBeVisible();
		await expect(page.getByRole("button", { name: "View guide" })).toHaveCount(
			0,
		);
	});

	test("닫기 버튼도 중단으로 저장하고, 설정에서 다시 선택할 수 있다.", async ({
		page,
	}) => {
		await page.goto(`/${LANGUAGE}${PATHS.login}`);
		await clearGuideLocalStorage(page);
		await page.getByTestId("test-login-button").click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}`));
		await page.getByRole("button", { name: "View guide" }).click();
		await page.locator(".driver-popover-close-btn").click();
		await expect(page.locator("#driver-popover-content")).toBeHidden();
		await expect
			.poll(() => page.evaluate(() => localStorage.getItem("guideDismissed")))
			.toBe("true");
		await expect(
			await page.evaluate(() => localStorage.getItem("guide")),
		).toBeNull();
		await page.reload();
		await expect(
			page.getByText("Go to a page you want to remember"),
		).toBeVisible();
		await expect(page.getByRole("button", { name: "View guide" })).toHaveCount(
			0,
		);

		await page.goto(`/${LANGUAGE}${PATHS.memosSetting}`);
		await page.getByRole("button", { name: "Restart guide" }).click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}$`));
		await expect(
			page.getByRole("button", { name: "View guide" }),
		).toBeVisible();
		await expect(page.locator("#driver-popover-content")).toHaveCount(0);
	});

	test("가이드 중 라우트를 떠나면 완료와 거절을 저장하지 않는다.", async ({
		page,
	}) => {
		await page.goto(`/${LANGUAGE}${PATHS.login}`);
		await clearGuideLocalStorage(page);
		await page.getByTestId("test-login-button").click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}`));
		await page.getByRole("button", { name: "View guide" }).click();
		await expect(page.locator("#driver-popover-content")).toBeVisible();
		await page.goto(`/${LANGUAGE}${PATHS.memosSetting}`);
		await expect(
			await page.evaluate(() => ({
				completed: localStorage.getItem("guide"),
				dismissed: localStorage.getItem("guideDismissed"),
			})),
		).toEqual({ completed: null, dismissed: null });
		await page.goto(`/${LANGUAGE}${PATHS.memos}`);
		await expect(
			page.getByRole("button", { name: "View guide" }),
		).toBeVisible();
	});

	test("5단계에서 메모 새로고침 버튼을 누르면, 가이드가 종료된다.", async ({
		page,
	}) => {
		// Navigate to login page first and clear localStorage
		await page.goto(`/${LANGUAGE}${PATHS.login}`);
		await clearGuideLocalStorage(page);

		// Login to get to memos page
		await page.getByTestId("test-login-button").click();
		await page.waitForURL(new RegExp(`/${LANGUAGE}${PATHS.memos}`));
		await page.getByRole("button", { name: "View guide" }).click();

		// Wait for guide to initialize
		await page
			.locator(".driver-popover-next-btn")
			.waitFor({ state: "visible", timeout: 15000 });

		// 고정 대기로 단계를 넘기면 하이라이트가 아직 이동 중이라 오버레이가 클릭을
		// 가로챈다. driver.js가 대상에 붙이는 driver-active-element를 기다린다.
		const nextButton = page.locator(".driver-popover-next-btn");

		await nextButton.click();
		await expect(page.locator("#driver-popover-description")).toHaveText(
			"Great! Now you can write memos. Don't worry, they save automatically.",
		);

		await nextButton.click();
		await expect(page.locator("#category")).toHaveClass(
			/driver-active-element/,
		);

		await nextButton.click();
		await expect(page.locator("#settings")).toHaveClass(
			/driver-active-element/,
		);

		// 새로고침 버튼은 ssr:false 동적 import라 청크가 늦으면 스켈레톤만 있다. 가이드는 다음을
		// 누르는 순간 대상이 DOM에 없으면 그 단계를 건너뛰고 끝나므로, 버튼이 붙은 뒤에 넘긴다.
		await expect(page.locator("#refresh")).toBeAttached();
		await nextButton.click();
		await expect(page.locator("#refresh")).toHaveClass(/driver-active-element/);

		await page.locator("#refresh").click();

		await expect(page.locator("#driver-popover-content")).toBeHidden();
		await expect
			.poll(() =>
				page.evaluate(() => ({
					completed: localStorage.getItem("guide"),
					dismissed: localStorage.getItem("guideDismissed"),
				})),
			)
			.toEqual({ completed: "true", dismissed: null });
	});
});
