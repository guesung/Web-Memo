import type { Page } from "@playwright/test";
import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { gotoSafely } from "../lib";
import {
	createMockSubscription,
	MockSupabaseStore,
	mockBillingApi,
	setupSupabaseMocks,
} from "../lib/mocks";

const SUBSCRIBE_BUTTON = "월 500원으로 구독하기";

/**
 * 설정 화면의 구독 카드. 결제 API는 목이며 실결제·실데이터를 쓰지 않는다.
 * 상태별로 결제 버튼이 있어야 할 때만 있는지(확인 중·조회 실패에는 없음)를 본다.
 */
test.describe("설정 구독 카드 (Mocked)", () => {
	const openSetting = async (
		page: Page,
		subscription: Parameters<typeof mockBillingApi>[1]["subscription"],
	) => {
		await setupSupabaseMocks(page, new MockSupabaseStore());
		await mockBillingApi(page, { subscription });
		await gotoSafely({
			page,
			url: `/ko${PATHS.memosSetting}`,
			regexp: new RegExp(PATHS.memosSetting),
		});
	};

	test("무료 계정은 보유 수·무료 AI 사용량과 구독 버튼을 보여준다", async ({
		page,
	}) => {
		await openSetting(page, { status: 200, body: createMockSubscription() });

		await expect(page.getByText("무료", { exact: true })).toBeVisible();
		await expect(page.getByText("38개 / 50개")).toBeVisible();
		await expect(page.getByText(/2회 \/ 10회/)).toBeVisible();
		await expect(
			page.getByRole("button", { name: SUBSCRIBE_BUTTON }),
		).toBeVisible();
	});

	test("약관에 동의하기 전에는 카드 등록 버튼이 비활성이다", async ({
		page,
	}) => {
		await openSetting(page, { status: 200, body: createMockSubscription() });

		await page.getByRole("button", { name: SUBSCRIBE_BUTTON }).click();
		const dialog = page.getByRole("dialog", { name: "웹 메모 구독" });
		const payButton = dialog.getByRole("button", {
			name: "카드 등록하고 결제",
		});
		await expect(payButton).toBeDisabled();

		await dialog.getByRole("checkbox").check();
		await expect(payButton).toBeEnabled();
	});

	test("구독 중이면 다음 결제일·카드·AI 사용량과 해지 버튼을 보여준다", async ({
		page,
	}) => {
		await openSetting(page, {
			status: 200,
			body: createMockSubscription({
				plan: "paid",
				status: "active",
				nextBillingAt: "2027-01-03T15:00:00.000Z",
				paidThrough: "2027-01-03T15:00:00.000Z",
				memoLimit: null,
				memoCount: 138,
				aiUsed: 12,
				aiLimit: 30,
				aiFreeUsed: 0,
				aiFreeLimit: 0,
				cardMasked: "신한 ••12",
			}),
		});

		await expect(page.getByText("구독 중", { exact: true })).toBeVisible();
		await expect(page.getByText(/다음 결제 1월 4일 · 신한 ••12/)).toBeVisible();
		await expect(page.getByText(/12회 사용/)).toBeVisible();
		await expect(page.getByRole("button", { name: "구독 해지" })).toBeVisible();
		await expect(
			page.getByRole("button", { name: SUBSCRIBE_BUTTON }),
		).toHaveCount(0);
	});

	test("확인 중이면 다시 확인만 있고 결제 버튼은 없다", async ({ page }) => {
		await openSetting(page, {
			status: 200,
			body: createMockSubscription({ status: "processing" }),
		});

		await expect(page.getByText("확인 중", { exact: true })).toBeVisible();
		await expect(page.getByRole("button", { name: "다시 확인" })).toBeVisible();
		await expect(
			page.getByRole("button", { name: SUBSCRIBE_BUTTON }),
		).toHaveCount(0);
	});

	test("조회가 실패하면 무료로 단정하지 않고 다시 시도를 보여준다", async ({
		page,
	}) => {
		await openSetting(page, {
			status: 503,
			body: { code: "SUBSCRIPTION_UNAVAILABLE", message: "unavailable" },
		});

		const alert = page
			.getByRole("alert")
			.filter({ hasText: "구독 정보를 불러오지 못했어요" });
		await expect(alert).toBeVisible({ timeout: 20_000 });
		await expect(
			alert.getByRole("button", { name: "다시 시도" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: SUBSCRIBE_BUTTON }),
		).toHaveCount(0);
	});
});
