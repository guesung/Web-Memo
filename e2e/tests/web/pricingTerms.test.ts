import { PATHS } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/web";
import { MockSupabaseStore, setupSupabaseMocks } from "../lib/mocks";

const LANGUAGES = [
	{
		language: "ko",
		pricingTitle: "무료로 시작하고, 필요하면 구독하세요",
		freeFeature: "메모 50개까지 저장 (휴지통 포함)",
		paidPrice: "월 500원",
		paidCta: "구독 알아보기",
		termsLink: "이용약관",
		termsTitle: "이용약관",
		termsSection: "해지",
		heroChip: "메모 50개까지 무료",
	},
	{
		language: "en",
		pricingTitle: "Start free, subscribe when you need more",
		freeFeature: "Save up to 50 memos (trash included)",
		paidPrice: "500 KRW / month",
		paidCta: "Learn about the subscription",
		termsLink: "Terms of Service",
		termsTitle: "Terms of Service",
		termsSection: "Cancellation",
		heroChip: "Free up to 50 memos",
	},
] as const;

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("랜딩 요금제와 이용약관", () => {
	test.beforeEach(async ({ page }) => {
		await setupSupabaseMocks(page, new MockSupabaseStore());
	});

	for (const {
		language,
		pricingTitle,
		freeFeature,
		paidPrice,
		paidCta,
		termsLink,
		termsTitle,
		termsSection,
		heroChip,
	} of LANGUAGES) {
		test(`${language} 소개 페이지에 무료·구독 카드 두 장이 보이고 비교가격이 없다`, async ({
			page,
		}) => {
			await page.goto(`/${language}${PATHS.introduce}`);

			await expect(page.getByText(heroChip)).toBeVisible();

			const pricing = page.locator("#pricing");
			await expect(
				pricing.getByRole("heading", { name: pricingTitle }),
			).toBeVisible();
			await expect(pricing.locator("article")).toHaveCount(2);
			await expect(
				pricing.getByText(freeFeature, { exact: true }),
			).toBeVisible();
			await expect(pricing.getByText(paidPrice, { exact: true })).toBeVisible();
			await expect(pricing).not.toContainText("3,000");
			await expect(pricing.locator("del, s")).toHaveCount(0);

			await expect(
				pricing.getByRole("link", { name: paidCta }),
			).toHaveAttribute("href", `/${language}${PATHS.memosSetting}`);
		});

		test(`${language} 소개 페이지 푸터에서 이용약관으로 이동한다`, async ({
			page,
		}) => {
			await page.goto(`/${language}${PATHS.introduce}`);
			await page.getByRole("link", { name: termsLink }).click();

			await expect(page).toHaveURL(`/${language}${PATHS.terms}`);
			await expect(page.getByRole("heading", { level: 1 })).toHaveText(
				termsTitle,
			);
			await expect(
				page.getByRole("heading", { level: 2, name: new RegExp(termsSection) }),
			).toBeVisible();
		});
	}

	test("구조화 데이터의 가격은 무료 0원과 월 500원 두 가지다", async ({
		page,
	}) => {
		await page.goto(`/ko${PATHS.introduce}`);

		const scripts = await page
			.locator('script[type="application/ld+json"]')
			.allTextContents();
		const application = scripts
			.map((script): IFOfferSchema => JSON.parse(script))
			.find((schema) => schema["@type"] === "SoftwareApplication");

		expect(
			application?.offers?.map((offer) => [offer.price, offer.priceCurrency]),
		).toEqual([
			["0", "KRW"],
			["500", "KRW"],
		]);
	});
});

interface IFOfferSchema {
	"@type"?: string;
	offers?: { price: string; priceCurrency: string }[];
}
