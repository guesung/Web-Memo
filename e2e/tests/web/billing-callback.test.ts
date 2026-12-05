import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import {
	createMockSubscription,
	MockSupabaseStore,
	mockBillingApi,
	setupSupabaseMocks,
} from "../lib/mocks";

const SUCCESS_QUERY =
	"result=success&sessionId=session-1&state=state-1&authKey=auth-1&customerKey=customer-1";
const CALLBACK_URL = "/ko/billing/callback";

/** 토스 인증 뒤 돌아오는 화면. 결제 API는 목이며 실결제를 하지 않는다 */
test.describe("결제 콜백 (Mocked)", () => {
	test.beforeEach(async ({ page }) => {
		await setupSupabaseMocks(page, new MockSupabaseStore());
	});

	test("결과를 모르면 재결제 없이 다시 확인과 설정으로만 보여준다", async ({
		page,
	}) => {
		const { getConfirmRequestCount } = await mockBillingApi(page, {
			subscription: { status: 200, body: createMockSubscription() },
			confirm: { status: 202, body: { code: "PAYMENT_PROCESSING" } },
		});

		await page.goto(`${CALLBACK_URL}?${SUCCESS_QUERY}`);

		await expect(
			page.getByText("결제 결과를 아직 확인하지 못했어요"),
		).toBeVisible();
		await expect(page.getByRole("button", { name: "다시 확인" })).toBeVisible();
		await expect(page.getByRole("link", { name: "설정으로" })).toBeVisible();
		await expect(page.getByRole("button", { name: /결제|구독/ })).toHaveCount(
			0,
		);
		expect(getConfirmRequestCount()).toBe(1);
	});

	test("다시 확인에서 완료되면 설정으로 이동한다", async ({ page }) => {
		let confirmCount = 0;
		await mockBillingApi(page, {
			subscription: { status: 200, body: createMockSubscription() },
			confirm: () => {
				confirmCount += 1;

				return confirmCount === 1
					? { status: 202, body: { code: "PAYMENT_PROCESSING" } }
					: { status: 200, body: createMockSubscription({ status: "active" }) };
			},
		});

		await page.goto(`${CALLBACK_URL}?${SUCCESS_QUERY}`);
		await page.getByRole("button", { name: "다시 확인" }).click();

		await expect(page).toHaveURL(new RegExp(PATHS.memosSetting));
	});

	test("카드가 승인되지 않으면 실패 화면과 설정 이동을 보여준다", async ({
		page,
	}) => {
		await mockBillingApi(page, {
			subscription: { status: 200, body: createMockSubscription() },
			confirm: { status: 402, body: { code: "PAYMENT_FAILED" } },
		});

		await page.goto(`${CALLBACK_URL}?${SUCCESS_QUERY}`);

		await expect(
			page.getByRole("alert").filter({ hasText: "결제를 완료하지 못했어요" }),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: "설정에서 다시 시도" }),
		).toBeVisible();
	});

	test("토스에서 취소하고 돌아오면 확정 요청 없이 실패 화면을 보여준다", async ({
		page,
	}) => {
		const { getConfirmRequestCount } = await mockBillingApi(page, {
			subscription: { status: 200, body: createMockSubscription() },
			confirm: { status: 200, body: createMockSubscription() },
		});

		await page.goto(`${CALLBACK_URL}?result=fail&code=PAY_PROCESS_CANCELED`);

		await expect(
			page.getByRole("alert").filter({ hasText: "결제를 완료하지 못했어요" }),
		).toBeVisible();
		expect(getConfirmRequestCount()).toBe(0);
	});
});
