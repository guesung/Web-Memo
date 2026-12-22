import { TEST_ENV } from "../../test/testEnv.js";
import { validateEnv } from "./env.validation.js";

describe("validateEnv", () => {
	it("필수 값이 빠지면 빠진 이름을 모두 담아 실패한다", () => {
		expect(() => validateEnv({})).toThrow(
			/WEBHOOK_SECRET, SLACK_FEEDBACK_WEBHOOK_URL, SLACK_SIGNUP_WEBHOOK_URL/,
		);
	});

	it("짧은 웹훅 비밀은 거부한다", () => {
		expect(() => validateEnv({ ...TEST_ENV, WEBHOOK_SECRET: "short" })).toThrow(
			/WEBHOOK_SECRET/,
		);
	});

	it("PORT 문자열을 숫자로 바꾸고, 없으면 4000을 쓴다", () => {
		expect(validateEnv({ ...TEST_ENV, PORT: "4010" }).PORT).toBe(4010);
		expect(validateEnv(TEST_ENV).PORT).toBe(4000);
	});

	it("Resend 키와 기능 플래그는 없어도 서버가 뜬다(선택 값)", () => {
		const env = validateEnv(TEST_ENV);

		expect(env.RESEND_API_KEY).toBeUndefined();
		expect(env.RESURFACE_ENABLED).toBeUndefined();
		expect(env.BLOG_DIGEST_ENABLED).toBeUndefined();
		// GitHub Secret이 비어 env 파일에 빈 값으로 적혀도 시작 검증이 죽지 않는다
		expect(() =>
			validateEnv({ ...TEST_ENV, RESEND_API_KEY: "" }),
		).not.toThrow();
	});

	it("카카오 로그인·블로그 수집 값은 없거나 비어 있어도 서버가 뜬다(선택 값)", () => {
		const env = validateEnv(TEST_ENV);

		expect(env.SUPABASE_URL).toBeUndefined();
		expect(env.SUPABASE_SERVICE_ROLE_KEY).toBeUndefined();
		expect(env.BLOG_CATALOG_INGEST_SECRET).toBeUndefined();
		expect(() =>
			validateEnv({
				...TEST_ENV,
				SUPABASE_URL: "",
				SUPABASE_SERVICE_ROLE_KEY: "",
				BLOG_CATALOG_INGEST_SECRET: "",
			}),
		).not.toThrow();
	});

	it("인증용 anon 키는 없거나 비어 있어도 서버가 뜬다(선택 값)", () => {
		expect(validateEnv(TEST_ENV).SUPABASE_ANON_KEY).toBeUndefined();
		expect(() =>
			validateEnv({ ...TEST_ENV, SUPABASE_ANON_KEY: "" }),
		).not.toThrow();
	});
});
