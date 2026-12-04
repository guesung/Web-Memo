import type { Page } from "@playwright/test";
import type { IFSubscriptionSummary } from "@web-memo/shared/hooks/billing";

/** 무료 계정의 구독 요약. 필요한 필드만 덮어써 상태를 만든다 */
export const createMockSubscription = (
	overrides: Partial<IFSubscriptionSummary> = {},
): IFSubscriptionSummary => ({
	plan: "free",
	status: "free",
	paidThrough: null,
	nextBillingAt: null,
	cancelAtPeriodEnd: false,
	memoCount: 38,
	memoLimit: 50,
	memoLimitGraceUntil: null,
	aiUsed: 0,
	aiLimit: 0,
	aiAvailable: true,
	aiFreeUsed: 2,
	aiFreeLimit: 10,
	aiResetAt: "2027-01-31T15:00:00.000Z",
	cardMasked: null,
	...overrides,
});

interface IFMockResponse {
	status: number;
	body: unknown;
}

interface IFMockBillingApiParams {
	/** GET /api/billing/subscription 응답. 함수면 요청마다 호출해 순서대로 바꿀 수 있다 */
	subscription: IFMockResponse | (() => IFMockResponse);
	/** POST /api/billing/confirm 응답 */
	confirm?: IFMockResponse | (() => IFMockResponse);
}

const resolve = (response: IFMockResponse | (() => IFMockResponse)) =>
	typeof response === "function" ? response() : response;

/**
 * 결제 API(`/api/billing/*`)를 목으로 가로챈다. 실제 결제·구독 서버에는 닿지 않는다.
 * @returns confirm 요청을 받은 횟수를 읽는 함수.
 */
export const mockBillingApi = async (
	page: Page,
	{ subscription, confirm }: IFMockBillingApiParams,
) => {
	let confirmRequestCount = 0;

	await page.route("**/api/billing/subscription", async (route) => {
		const { status, body } = resolve(subscription);
		await route.fulfill({
			status,
			contentType: "application/json",
			body: JSON.stringify(body),
		});
	});

	if (confirm) {
		await page.route("**/api/billing/confirm", async (route) => {
			confirmRequestCount += 1;
			const { status, body } = resolve(confirm);
			await route.fulfill({
				status,
				contentType: "application/json",
				body: JSON.stringify(body),
			});
		});
	}

	return { getConfirmRequestCount: () => confirmRequestCount };
};
