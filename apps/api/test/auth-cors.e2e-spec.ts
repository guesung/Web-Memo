import { Controller, Get, type INestApplication, UseGuards } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { AuthModule } from "../src/auth/auth.module.js";
import { CurrentUser } from "../src/auth/current-user.decorator.js";
import type { AuthUser } from "../src/auth/auth-user.js";
import { SupabaseAuthGuard } from "../src/auth/supabase-auth.guard.js";
import { configureCors } from "../src/http/cors.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { TEST_ENV } from "./testEnv.js";

const USER = { id: "11111111-2222-4333-8444-555555555555", email: "a@b.co" };

// 가드·@CurrentUser가 실제 HTTP 요청에서 도는지 보려는 테스트 전용 라우트
@Controller("auth-probe")
@UseGuards(SupabaseAuthGuard)
class ProbeController {
	@Get()
	whoAmI(@CurrentUser() user: AuthUser) {
		return user;
	}
}

describe("인증 가드", () => {
	let app: INestApplication;
	const fetchMock = vi.fn();

	beforeAll(async () => {
		process.env.SUPABASE_URL = "https://project.supabase.test";
		process.env.SUPABASE_ANON_KEY = "anon-key";

		const moduleRef = await Test.createTestingModule({
			imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), AuthModule],
			controllers: [ProbeController],
		}).compile();

		app = moduleRef.createNestApplication();
		await app.init();
	});

	afterAll(async () => {
		await app.close();
		delete process.env.SUPABASE_URL;
		delete process.env.SUPABASE_ANON_KEY;
	});

	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
			// supertest가 로컬 서버로 보내는 요청은 진짜 fetch가 아니라 http라서 여기로 오지 않는다
			return fetchMock(url, init);
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("토큰이 없으면 401 { error: 'unauthorized' }", async () => {
		const response = await request(app.getHttpServer()).get("/auth-probe");

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: "unauthorized" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("유효한 토큰이면 @CurrentUser로 { id, email }을 받는다", async () => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify({ ...USER, aud: "authenticated" })));

		const response = await request(app.getHttpServer())
			.get("/auth-probe")
			.set("Authorization", "Bearer e2e-valid-token");

		expect(response.status).toBe(200);
		expect(response.body).toEqual(USER);
		expect(fetchMock.mock.calls[0]?.[0]).toBe("https://project.supabase.test/auth/v1/user");
	});

	it("GoTrue가 거절하면 401, 장애면 503", async () => {
		fetchMock.mockResolvedValueOnce(new Response("{}", { status: 401 }));
		const rejected = await request(app.getHttpServer())
			.get("/auth-probe")
			.set("Authorization", "Bearer e2e-rejected-token");

		fetchMock.mockResolvedValueOnce(new Response("{}", { status: 502 }));
		const down = await request(app.getHttpServer())
			.get("/auth-probe")
			.set("Authorization", "Bearer e2e-down-token");

		expect(rejected.status).toBe(401);
		expect(rejected.body).toEqual({ error: "unauthorized" });
		expect(down.status).toBe(503);
		expect(down.body).toEqual({ error: "auth_unavailable" });
	});
});

describe("CORS 허용 목록", () => {
	let app: NestExpressApplication;

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
			.overrideProvider(PrismaService)
			.useValue({})
			.compile();

		app = moduleRef.createNestApplication<NestExpressApplication>();
		configureCors(app, "http://localhost:3100");
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	const preflight = (origin: string, path = "/health") =>
		request(app.getHttpServer())
			.options(path)
			.set("Origin", origin)
			.set("Access-Control-Request-Method", "GET")
			.set("Access-Control-Request-Headers", "authorization");

	it.each([
		"https://www.webmemo.xyz",
		"https://webmemo.xyz",
		"https://staging.webmemo.xyz",
		"http://localhost:3000",
		"http://localhost:3100",
		"chrome-extension://eaiojpmgklfngpjddhoalgcpkepgkclh",
	])("%s 출처의 사전 요청을 허용한다", async (origin) => {
		const response = await preflight(origin);

		expect(response.status).toBe(204);
		expect(response.headers["access-control-allow-origin"]).toBe(origin);
		expect(response.headers["access-control-allow-headers"]).toBe("authorization,content-type");
		expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
	});

	it.each([
		"https://evil.example",
		"https://www.webmemo.xyz.evil.example",
		"chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		"null",
	])("%s 출처에는 CORS 헤더를 주지 않는다", async (origin) => {
		const response = await preflight(origin);

		expect(response.headers["access-control-allow-origin"]).toBeUndefined();
	});

	it("실제 요청에도 허용된 출처에만 헤더를 준다", async () => {
		const allowed = await request(app.getHttpServer())
			.get("/health")
			.set("Origin", "https://www.webmemo.xyz");
		const denied = await request(app.getHttpServer())
			.get("/health")
			.set("Origin", "https://evil.example");

		expect(allowed.headers["access-control-allow-origin"]).toBe("https://www.webmemo.xyz");
		expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
	});

	it("Origin이 없는 서버 간 호출(웹훅·카카오 로그인)은 영향을 받지 않는다", async () => {
		const kakao = await request(app.getHttpServer()).post("/auth/kakao").send({});
		const webhook = await request(app.getHttpServer()).post("/webhooks/feedback").send({});

		// CORS가 막았다면 본문 검사까지 가지 못한다. 가드·본문 검사의 본래 응답이 그대로 나온다
		expect(kakao.status).toBe(400);
		expect(webhook.status).toBe(401);
	});

	it("수신 거부 엔드포인트는 자체 CORS 응답(*)을 그대로 유지한다", async () => {
		const response = await preflight("https://example.org", "/weekly-report/unsubscribe");

		expect(response.status).toBe(204);
		expect(response.headers["access-control-allow-origin"]).toBe("*");
	});
});
