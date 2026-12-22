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

const MEMO_ROW = {
	id: 1,
	user_id: ALICE.id,
	title: "글",
	url: "https://example.com/a",
	memo: "본문",
	updated_at: "2026-11-22T10:00:00.123456+00:00",
	category_id: 3,
	category: { id: 3, name: "work", color: "#f00" },
};

const createPrisma = () => ({
	$queryRaw: vi.fn(async (sql: Sql) =>
		sql.text.startsWith("select count(*)") ? [{ count: 1 }] : [{ row: MEMO_ROW }],
	),
});

describe("GET /memos", () => {
	let app: INestApplication;
	const prisma = createPrisma();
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

	const get = (query: Record<string, string | string[]> = {}, token = "alice-token") =>
		request(app.getHttpServer()).get("/memos").query(query).set("Authorization", `Bearer ${token}`);

	it("토큰이 없으면 401이고 DB를 건드리지 않는다", async () => {
		const response = await request(app.getHttpServer()).get("/memos");

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: "unauthorized" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("거절된 토큰도 401", async () => {
		const response = await get({}, "forged-token");

		expect(response.status).toBe(401);
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("{ data, count }로 답한다", async () => {
		const response = await get({ limit: "20" });

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ data: [MEMO_ROW], count: 1 });
	});

	it("withCount=false면 count는 null이고 개수 쿼리는 나가지 않는다", async () => {
		const response = await get({ withCount: "false" });

		expect(response.body).toEqual({ data: [MEMO_ROW], count: null });
		expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
	});

	it("쿼리는 항상 토큰의 사용자로 걸러진다 — 다른 사용자의 id는 요청으로 바꿀 수 없다", async () => {
		await get({}, "alice-token");
		await get({ userId: BOB.id, user_id: BOB.id }, "alice-token");
		await get({}, "bob-token");

		const owners = prisma.$queryRaw.mock.calls.map(([sql]) => sql.values[0]);

		// 요청마다 쿼리 둘(목록·개수). userId 파라미터는 무시된다
		expect(owners).toEqual([ALICE.id, ALICE.id, ALICE.id, ALICE.id, BOB.id, BOB.id]);
		for (const [sql] of prisma.$queryRaw.mock.calls) {
			expect(sql.text).toContain("m.user_id = $1::uuid");
			expect(sql.values).not.toContain(BOB.id === sql.values[0] ? ALICE.id : BOB.id);
		}
	});

	it("필터·정렬·커서 파라미터가 쿼리 조건으로 넘어간다", async () => {
		const response = await get({
			category: "work",
			isWish: "true",
			searchQuery: "react",
			domain: "example.com",
			sortBy: "created_at",
			cursorValue: "2026-11-22T10:00:00.123456+00:00",
			cursorId: "42",
			limit: "5",
		});

		expect(response.status).toBe(200);

		const listSql = prisma.$queryRaw.mock.calls[0]?.[0] as Sql;

		expect(listSql.text).toContain("c.name = $");
		expect(listSql.text).toContain('m."isWish" = $');
		expect(listSql.text).toContain("m.created_at <");
		expect(listSql.text).toContain("order by m.created_at desc nulls last, m.id desc");
		expect(listSql.values).toContain("work");
		expect(listSql.values).toContain("42");
		expect(listSql.values.at(-1)).toBe(5);
	});

	it.each([
		[{ limit: "101" }],
		[{ sortBy: "memo" }],
		[{ isWish: "maybe" }],
		[{ cursorId: "abc" }],
		[{ cursor: "x", cursorId: "1" }],
		[{ domain: "bad domain" }],
		[{ category: ["a", "b"] }],
	])("잘못된 쿼리 %j는 400 { error: 'invalid_query' }", async (query) => {
		const response = await get(query);

		expect(response.status).toBe(400);
		expect(response.body).toMatchObject({ error: "invalid_query" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("DB 오류는 500 { error: 'internal_error' }이고 내부 정보를 싣지 않는다", async () => {
		prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));

		const response = await get();

		expect(response.status).toBe(500);
		expect(response.body).toEqual({ error: "internal_error" });
		expect(JSON.stringify(response.body)).not.toContain("secret-host");
	});
});

describe("GET /memos — 인증 설정이 없을 때", () => {
	it("SUPABASE_ANON_KEY가 없으면 503 auth_unavailable", async () => {
		delete process.env.SUPABASE_ANON_KEY;
		process.env.SUPABASE_URL = "https://project.supabase.test";

		const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
			.overrideProvider(PrismaService)
			.useValue(createPrisma())
			.compile();
		const app = moduleRef.createNestApplication();

		await app.init();

		const response = await request(app.getHttpServer())
			.get("/memos")
			.set("Authorization", "Bearer some-token");

		expect(response.status).toBe(503);
		expect(response.body).toEqual({ error: "auth_unavailable" });

		await app.close();
		delete process.env.SUPABASE_URL;
	});
});
