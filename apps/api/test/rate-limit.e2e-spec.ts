import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const IP_LIMIT = 3;
const USER_LIMIT = 4;
const USERS_BY_TOKEN: Record<string, { id: string; email: string }> = {
	"alice-token": { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "alice@test.co" },
	"bob-token": { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "bob@test.co" },
};

describe("전역 rate limit", () => {
	let app: INestApplication;
	const prisma = {
		$queryRaw: vi.fn(async () => [{ row: null }]),
		$executeRaw: vi.fn(async () => 1),
	};
	const gotrue = vi.fn(async (_url: string, init: RequestInit) => {
		const token = String((init.headers as Record<string, string>).Authorization).replace(
			"Bearer ",
			"",
		);
		const user = USERS_BY_TOKEN[token];

		return user ? new Response(JSON.stringify(user)) : new Response("{}", { status: 401 });
	});

	beforeAll(async () => {
		process.env.RATE_LIMIT_IP_PER_MINUTE = String(IP_LIMIT);
		process.env.RATE_LIMIT_USER_PER_MINUTE = String(USER_LIMIT);
		process.env.SUPABASE_URL = "https://project.supabase.test";
		process.env.SUPABASE_ANON_KEY = "anon-key";
		vi.stubGlobal("fetch", gotrue);

		const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
			.overrideProvider(PrismaService)
			.useValue(prisma)
			.compile();

		app = moduleRef.createNestApplication();
		await app.init();
	});

	afterAll(async () => {
		await app.close();
		vi.unstubAllGlobals();
		delete process.env.RATE_LIMIT_IP_PER_MINUTE;
		delete process.env.RATE_LIMIT_USER_PER_MINUTE;
		delete process.env.SUPABASE_URL;
		delete process.env.SUPABASE_ANON_KEY;
	});

	const http = () => request(app.getHttpServer());

	it("로그인하지 않은 호출은 IP당 한도를 넘으면 429 { error: rate_limited }와 Retry-After를 받고, 다른 IP는 영향이 없다", async () => {
		for (let index = 0; index < IP_LIMIT; index += 1) {
			const response = await http().get("/notices/latest").set("x-real-ip", "9.0.0.1");

			expect(response.status).toBe(200);
		}

		const blocked = await http().get("/notices/latest").set("x-real-ip", "9.0.0.1");

		expect(blocked.status).toBe(429);
		expect(blocked.body).toEqual({ error: "rate_limited" });
		expect(Number(blocked.headers["retry-after"])).toBeGreaterThanOrEqual(1);

		const other = await http().get("/notices/latest").set("x-real-ip", "9.0.0.2");

		expect(other.status).toBe(200);
	});

	it("로그인 사용자는 사용자 id로 센다: 한도는 IP 한도와 따로이고, 다른 사용자는 영향이 없다", async () => {
		const call = (token: string) =>
			http().get("/settings").set({ Authorization: `Bearer ${token}`, "x-real-ip": "9.0.0.3" });

		for (let index = 0; index < USER_LIMIT; index += 1) {
			expect((await call("alice-token")).status).not.toBe(429);
		}

		expect((await call("alice-token")).status).toBe(429);
		expect((await call("bob-token")).status).not.toBe(429);
	});

	it("거절된 토큰은 IP 한도로 세어 401을 주다가 넘으면 429를 준다", async () => {
		const call = () =>
			http().get("/settings").set({ Authorization: "Bearer forged", "x-real-ip": "9.0.0.4" });

		for (let index = 0; index < IP_LIMIT; index += 1) {
			expect((await call()).status).toBe(401);
		}

		expect((await call()).status).toBe(429);
	});

	it.each([
		["GET", "/health"],
		["POST", "/webhooks/feedback"],
		["POST", "/webhooks/signup"],
		["POST", "/jobs/weekly-memo-report"],
		["POST", "/jobs/daily-article-reminder"],
		["GET", "/weekly-report/click"],
		["POST", "/weekly-report/unsubscribe"],
		["POST", "/blog-catalog/ingest"],
	])("%s %s는 제외 경로라 한도를 넘겨도 429가 아니다", async (method, path) => {
		const ip = `9.1.0.${path.length}`;

		for (let index = 0; index < IP_LIMIT * 3; index += 1) {
			const response = await http()
				[method === "GET" ? "get" : "post"](path)
				.set("x-real-ip", ip);

			expect(response.status).not.toBe(429);
		}
	});
});
