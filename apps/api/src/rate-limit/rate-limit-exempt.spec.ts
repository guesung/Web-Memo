import { isRateLimitExempt } from "./rate-limit-exempt.js";

describe("isRateLimitExempt", () => {
	it.each([
		"/health",
		"/health/",
		"/HEALTH",
		"/webhooks/feedback",
		"/webhooks/signup",
		"/jobs/weekly-memo-report",
		"/jobs/daily-article-reminder",
		"/weekly-report/click",
		"/weekly-report/unsubscribe",
		"/blog-catalog/ingest",
	])("%s는 제외한다", (path) => {
		expect(isRateLimitExempt(path)).toBe(true);
	});

	it.each([
		"/memos",
		"/feedbacks",
		"/auth/kakao",
		"/notices/latest",
		"/public/memo-count",
		"/weekly-report/test-send",
		"/webhooks",
		"/jobsx/foo",
		"/healthz",
		"/admin/stats",
	])("%s는 제한한다", (path) => {
		expect(isRateLimitExempt(path)).toBe(false);
	});
});
