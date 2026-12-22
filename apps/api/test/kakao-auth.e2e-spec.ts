import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";

const PATH = "/auth/kakao";
const SUPABASE_URL = "https://project.supabase.test";
const SERVICE_KEY = "service-role-key-for-test";

type FetchCall = [string, RequestInit & { headers?: Record<string, string> }];

const json = (body: object, status = 200) =>
	new Response(JSON.stringify(body), { status });

const createApp = async () => {
	const moduleRef = await Test.createTestingModule({
		imports: [AppModule],
	}).compile();
	const app = moduleRef.createNestApplication();

	await app.init();

	return app;
};

describe("POST /auth/kakao", () => {
	let app: INestApplication;

	const post = (body: object | string) =>
		request(app.getHttpServer()).post(PATH).send(body);

	afterEach(async () => {
		await app.close();
		vi.unstubAllGlobals();
		delete process.env.SUPABASE_URL;
		delete process.env.SUPABASE_SERVICE_ROLE_KEY;
	});

	describe("Supabase 설정이 없을 때", () => {
		beforeEach(async () => {
			delete process.env.SUPABASE_URL;
			delete process.env.SUPABASE_SERVICE_ROLE_KEY;
			app = await createApp();
		});

		it("kakao_access_token이 없으면 400(원본과 같은 문구)이다", async () => {
			for (const body of [{}, { kakao_access_token: "" }, { kakao_access_token: 123 }]) {
				const response = await post(body);

				expect(response.status).toBe(400);
				expect(response.body).toEqual({ error: "kakao_access_token is required" });
			}
		});

		it("설정이 없으면 카카오를 부르지 않고 503(auth_not_configured)이다", async () => {
			const fetchMock = vi.fn();

			vi.stubGlobal("fetch", fetchMock);

			const response = await post({ kakao_access_token: "tok" });

			expect(response.status).toBe(503);
			expect(response.body).toEqual({ error: "auth_not_configured" });
			expect(fetchMock).not.toHaveBeenCalled();
		});
	});

	describe("Supabase 설정이 있을 때", () => {
		beforeEach(async () => {
			process.env.SUPABASE_URL = SUPABASE_URL;
			process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_KEY;
			app = await createApp();
		});

		it("카카오 토큰이 거절되면 401(Invalid Kakao token)이고 Supabase를 부르지 않는다", async () => {
			const fetchMock = vi.fn().mockResolvedValue(json({}, 401));

			vi.stubGlobal("fetch", fetchMock);

			const response = await post({ kakao_access_token: "bad" });

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: "Invalid Kakao token" });
			expect(fetchMock).toHaveBeenCalledTimes(1);
		});

		it("카카오 계정에 이메일이 없으면 400이다", async () => {
			vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ id: 1, kakao_account: {} })));

			const response = await post({ kakao_access_token: "tok" });

			expect(response.status).toBe(400);
			expect(response.body).toEqual({ error: "Email not available from Kakao account" });
		});

		it("기존 사용자는 { email, token }을 돌려준다", async () => {
			const fetchMock = vi
				.fn<(url: string, init: RequestInit) => Promise<Response>>()
				.mockResolvedValueOnce(json({ id: 1, kakao_account: { email: "user@example.com" } }))
				.mockResolvedValueOnce(json({ hashed_token: "hash-1", action_link: "x" }));

			vi.stubGlobal("fetch", fetchMock);

			const response = await post({ kakao_access_token: "tok" });

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ email: "user@example.com", token: "hash-1" });

			const [adminUrl, adminInit] = fetchMock.mock.calls[1] as FetchCall;

			expect(adminUrl).toBe(`${SUPABASE_URL}/auth/v1/admin/generate_link`);
			expect(adminInit.headers?.Authorization).toBe(`Bearer ${SERVICE_KEY}`);
		});

		it("새 사용자는 만든 뒤 다시 발급해 돌려준다", async () => {
			const fetchMock = vi
				.fn<(url: string, init: RequestInit) => Promise<Response>>()
				.mockResolvedValueOnce(json({ id: 9, properties: { nickname: "닉" }, kakao_account: { email: "new@example.com" } }))
				.mockResolvedValueOnce(json({ msg: "User not found" }, 404))
				.mockResolvedValueOnce(json({ id: "u" }))
				.mockResolvedValueOnce(json({ hashed_token: "hash-2" }));

			vi.stubGlobal("fetch", fetchMock);

			const response = await post({ kakao_access_token: "tok" });

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ email: "new@example.com", token: "hash-2" });
			expect((fetchMock.mock.calls[2] as FetchCall)[0]).toBe(`${SUPABASE_URL}/auth/v1/admin/users`);
		});

		it("사용자 생성이 거절되면 그 문구로 500이다", async () => {
			vi.stubGlobal(
				"fetch",
				vi
					.fn()
					.mockResolvedValueOnce(json({ id: 9, kakao_account: { email: "new@example.com" } }))
					.mockResolvedValueOnce(json({ msg: "nope" }, 404))
					.mockResolvedValueOnce(json({ msg: "Database error creating new user" }, 500)),
			);

			const response = await post({ kakao_access_token: "tok" });

			expect(response.status).toBe(500);
			expect(response.body).toEqual({ error: "Database error creating new user" });
		});

		it("카카오에 닿지 못하면 내부 정보 없이 500이다", async () => {
			vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("getaddrinfo ENOTFOUND kapi.kakao.com")));

			const response = await post({ kakao_access_token: "tok" });

			expect(response.status).toBe(500);
			expect(response.body).toEqual({ error: "internal_error" });
		});
	});
});
