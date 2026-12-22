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

const ROW = { id: 1, user_id: ALICE.id, show_summary: true, weekly_report_email: null };

describe("설정 API", () => {
	let app: INestApplication;
	const prisma = { $queryRaw: vi.fn(async (_sql: Sql) => [{ row: ROW }]) };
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
		prisma.$queryRaw.mockClear();
	});


	const http = () => request(app.getHttpServer());
	const as = (token: string) => ({
		get: (path: string) => http().get(path).set("Authorization", `Bearer ${token}`),
		put: (path: string, body?: object) =>
			http().put(path).send(body).set("Authorization", `Bearer ${token}`),
	});
	const alice = as("alice-token");

	it.each([
		["get", "/settings"],
		["put", "/settings"],
	] as const)("%s %s: 토큰이 없으면 401이고 DB를 건드리지 않는다", async (method, path) => {
		const response = await http()[method](path);

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: "unauthorized" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("거절된 토큰도 401이다", async () => {
		expect((await as("bad-token").get("/settings")).status).toBe(401);
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("GET: { data: 행 }, 저장한 적이 없으면 { data: null }", async () => {
		expect((await alice.get("/settings")).body).toEqual({ data: ROW });

		prisma.$queryRaw.mockResolvedValueOnce([]);

		expect((await alice.get("/settings")).body).toEqual({ data: null });
	});

	it("PUT: 저장된 행을 { data }로 돌려준다", async () => {
		const response = await alice.put("/settings", { show_summary: false });

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ data: ROW });
	});

	it("격리: 모든 쿼리는 토큰의 사용자로 걸러지고 본문의 user_id·id는 무시된다", async () => {
		const spoof = { show_summary: true, user_id: BOB.id, id: 99 };

		for (const send of [
			(client: ReturnType<typeof as>) => client.get("/settings"),
			(client: ReturnType<typeof as>) => client.put("/settings", spoof),
		]) {
			prisma.$queryRaw.mockClear();
			await send(alice);
			await send(as("bob-token"));

			const calls = prisma.$queryRaw.mock.calls.map(([sql]) => sql.values.join("|"));

			expect(calls[0]).toContain(ALICE.id);
			expect(calls[0]).not.toContain(BOB.id);
			expect(calls[1]).toContain(BOB.id);
			expect(calls[1]).not.toContain(ALICE.id);
		}
	});

	it.each([
		["불리언이 아님", { show_summary: "yes" }],
		["불리언 자리에 null", { show_impression: null }],
		["메일 주소 형식이 아님", { weekly_report_email: "not-an-email" }],
		["메일 주소가 숫자", { weekly_report_email: 1 }],
		["메일 주소가 너무 김", { weekly_report_email: `${"a".repeat(320)}@b.co` }],
	])("잘못된 본문(%s)은 400 invalid_body", async (_name, body) => {
		const response = await alice.put("/settings", body);

		expect(response.status).toBe(400);
		expect(response.body).toMatchObject({ error: "invalid_body" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("바꿀 필드가 없으면(빈 본문·모르는 필드뿐) 400 invalid_setting", async () => {
		for (const body of [{}, { foo: 1 }]) {
			const response = await alice.put("/settings", body);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_setting" });
		}

		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("메일 주소를 null로 비우는 것은 허용한다", async () => {
		expect((await alice.put("/settings", { weekly_report_email: null })).status).toBe(200);
	});

	it("DB 오류는 500이고 내부 정보를 싣지 않는다", async () => {
		prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));
		const failed = await alice.get("/settings");

		expect(failed.status).toBe(500);
		expect(failed.body).toEqual({ error: "internal_error" });
		expect(JSON.stringify(failed.body)).not.toContain("secret-host");
	});
});
