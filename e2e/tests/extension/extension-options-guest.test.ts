import { getExtensionUrl } from "@web-memo/shared/constants";
import { expect, test } from "../fixtures/extension";

// 비로그인 전제다. 기본값(true)이면 setup 인증 쿠키가 복사돼 확장이 로그인 상태로 뜬다.
test.use({ reuseWebAuth: false });

/**
 * 로그인하지 않으면 계정에 저장되는 설정 카드(메모 입력 항목·AI 기능)를 그리지 않는다.
 * 그리면 저장 훅이 Supabase 클라이언트를 찾지 못해 카드가 "설정을 불러오지 못했어요"로 바뀐다.
 */
test("로그인하지 않으면 설정 페이지에 오류 카드 없이 기기 설정만 보인다 (Mocked)", async ({
	page,
}) => {
	const optionsPage = await page.context().newPage();
	await optionsPage.goto(getExtensionUrl("options/index.html"));

	await expect(optionsPage.locator("#response-language")).toBeVisible();
	await expect(
		optionsPage
			.getByRole("heading", { name: /^(하이라이트|Highlight)$/ })
			.first(),
	).toBeVisible();
	await expect(
		optionsPage.getByText(/설정을 불러오지 못했어요|Couldn't load settings/),
	).toHaveCount(0);
	await expect(
		optionsPage.getByRole("heading", {
			name: /^(메모 입력 항목|Memo fields)$/,
		}),
	).toHaveCount(0);
	await expect(optionsPage.locator("#summary-enabled")).toHaveCount(0);
});
