import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import type { Sql } from "../src/generated/prisma/internal/prismaNamespace.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const ALICE = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "alice@test.co" };
const BOB = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "bob@test.co" };
const USERS_BY_TOKEN: Record<string, typeof ALICE> = {
	"alice-token": ALICE,
	"bob-token": BOB,
};

describe("피드백 API", () => {
	let app: INestApplication;
	const prisma = { $executeRaw: vi.fn(async (_sql: Sql) => 1) };
	const gotrue = vi.fn(async (_url: string, init: RequestInit) => {
		const token = String((init.headers as Record<string, string>).Authorization).replace(
			"Bearer ",
			"",
		);
		const user = USERS_BY_TOKEN[token];

		return user ? new Response(JSON.stringify(user)) : new Response("{}", { status: 401 });
	});

	beforeAll(async () => {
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
		delete process.env.SUPABASE_URL;
		delete process.env.SUPABASE_ANON_KEY;
	});

	beforeEach(() => {
		prisma.$executeRaw.mockClear();
	});

	const http = () => request(app.getHttpServer());
	const submit = (body?: object, headers: Record<string, string> = {}) =>
		http().post("/feedbacks").set(headers).send(body);

	it("로그인 없이 보내면 익명(user_id null)으로 저장하고 201 { data: null }, 인증 서버는 부르지 않는다", async () => {
		const response = await submit({ content: "좋아요", email: "a@b.co", source_path: "/ko" }, { "x-real-ip": "10.0.0.1" });

		expect(response.status).toBe(201);
		expect(response.body).toEqual({ data: null });
		expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
		expect(prisma.$executeRaw.mock.calls[0][0].values).toEqual(["좋아요", "a@b.co", "/ko", null]);
		expect(gotrue).not.toHaveBeenCalled();
	});

	it("토큰을 보내면 작성자는 토큰의 사용자이고 본문의 user_id는 무시된다", async () => {
		const response = await submit(
			{ content: "hi", user_id: BOB.id },
			{ Authorization: "Bearer alice-token", "x-real-ip": "10.0.0.2" },
		);

		expect(response.status).toBe(201);

		const values = prisma.$executeRaw.mock.calls[0][0].values;

		expect(values).toContain(ALICE.id);
		expect(values).not.toContain(BOB.id);
	});

	it("거절된 토큰은 익명으로 받지 않고 401이다", async () => {
		const response = await submit({ content: "hi" }, { Authorization: "Bearer bad-token", "x-real-ip": "10.0.0.3" });

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: "unauthorized" });
		expect(prisma.$executeRaw).not.toHaveBeenCalled();
	});

	// 검증 실패도 호출 수에 들어가므로 케이스마다 다른 IP를 쓴다
	let index = 0;

	it.each([
		["content 없음", {}],
		["content가 비어 있음", { content: "" }],
		["content가 숫자", { content: 1 }],
		["content가 너무 김", { content: "a".repeat(10_001) }],
		["email이 숫자", { content: "a", email: 1 }],
		["source_path가 너무 김", { content: "a", source_path: "/".repeat(2_001) }],
	])("잘못된 본문(%s)은 400 invalid_body", async (_name, body) => {
		const response = await submit(body, { "x-real-ip": `10.1.0.${index++}` });

		expect(response.status).toBe(400);
		expect(response.body).toMatchObject({ error: "invalid_body" });
		expect(prisma.$executeRaw).not.toHaveBeenCalled();
	});

	it("IP당 분당 5회를 넘으면 429 rate_limited와 Retry-After이고 저장하지 않는다. 다른 IP는 영향이 없다", async () => {
		const headers = { "x-real-ip": "10.9.9.9" };

		for (let index = 0; index < 5; index += 1) {
			expect((await submit({ content: "a" }, headers)).status).toBe(201);
		}

		prisma.$executeRaw.mockClear();

		const limited = await submit({ content: "a" }, headers);

		expect(limited.status).toBe(429);
		expect(limited.body).toEqual({ error: "rate_limited" });
		expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
		expect(prisma.$executeRaw).not.toHaveBeenCalled();

		expect((await submit({ content: "a" }, { "x-real-ip": "10.9.9.8" })).status).toBe(201);
	});

	it("429는 인증 서버 호출보다 먼저 막는다", async () => {
		const headers = { "x-real-ip": "10.8.8.8", Authorization: "Bearer alice-token" };

		for (let index = 0; index < 5; index += 1) {
			await submit({ content: "a" }, headers);
		}

		gotrue.mockClear();

		expect((await submit({ content: "a" }, headers)).status).toBe(429);
		expect(gotrue).not.toHaveBeenCalled();
	});

	it("웹훅(POST /webhooks/feedback)은 그대로 비밀 헤더가 필요하다", async () => {
		expect((await http().post("/webhooks/feedback").send({})).status).toBe(401);
	});

	it("DB 오류는 500이고 내부 정보를 싣지 않는다", async () => {
		prisma.$executeRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));

		const failed = await submit({ content: "a" }, { "x-real-ip": "10.0.0.7" });

		expect(failed.status).toBe(500);
		expect(failed.body).toEqual({ error: "internal_error" });
		expect(JSON.stringify(failed.body)).not.toContain("secret-host");
	});
});
