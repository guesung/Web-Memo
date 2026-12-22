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

const MEMO_ROW = { id: 1, user_id: ALICE.id, title: "글", category: null };

describe("메모 읽기·쓰기·휴지통 API", () => {
	let app: INestApplication;
	const prisma = {
		$queryRaw: vi.fn(async (sql: Sql) => {
			const text = sql.text.replace(/\s+/g, " ");

			if (text.includes("memo.get_memo_count()")) return [{ count: 42 }];
			if (text.includes("count(*)::int as count from memo.memo m")) return [{ count: 3 }];
			if (text.includes("select m.url")) return [{ url: "https://b.com/x" }, { url: "https://a.com/y" }];

			return [{ row: MEMO_ROW }];
		}),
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
		get: (path: string, query: Record<string, string> = {}) =>
			http().get(path).query(query).set("Authorization", `Bearer ${token}`),
		post: (path: string, body?: object) =>
			http().post(path).send(body).set("Authorization", `Bearer ${token}`),
		put: (path: string, body?: object) =>
			http().put(path).send(body).set("Authorization", `Bearer ${token}`),
		patch: (path: string, body?: object) =>
			http().patch(path).send(body).set("Authorization", `Bearer ${token}`),
		delete: (path: string, body?: object) =>
			http().delete(path).send(body).set("Authorization", `Bearer ${token}`),
	});
	const alice = as("alice-token");

	const ROUTES = [
		["GET", "/memos/count"],
		["GET", "/memos/by-url?url=https://a.com"],
		["GET", "/memos/same-path?url=https://a.com"],
		["GET", "/memos/all"],
		["GET", "/memos/domains"],
		["GET", "/memos/candidates?limit=5"],
		["GET", "/memos/1"],
	] as const;

	describe("인증", () => {
		it.each(ROUTES)("%s %s: 토큰이 없으면 401이고 DB를 건드리지 않는다", async (method, path) => {
			const response = await http()[
				method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete"
			](path);

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: "unauthorized" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("거절된 토큰도 401", async () => {
			const response = await as("forged").get("/memos/all");

			expect(response.status).toBe(401);
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});
	});

	describe("읽기", () => {
		it("응답은 { data }이고 count·domains는 원본 data 모양(숫자·문자열 배열)이다", async () => {
			expect((await alice.get("/memos/count")).body).toEqual({ data: 3 });
			expect((await alice.get("/memos/all")).body).toEqual({ data: [MEMO_ROW] });
			expect((await alice.get("/memos/1")).body).toEqual({ data: [MEMO_ROW] });
			expect((await alice.get("/memos/domains")).body).toEqual({ data: ["a.com", "b.com"] });
		});

		it("모든 읽기 쿼리는 토큰의 사용자로 걸러진다 — 요청의 userId·user_id는 무시된다", async () => {
			const spoof = { userId: BOB.id, user_id: BOB.id, url: "https://a.com/p", limit: "5" };

			for (const path of [
				"/memos/count",
				"/memos/by-url",
				"/memos/same-path",
				"/memos/all",
				"/memos/domains",
				"/memos/candidates",
				"/memos/1",
			]) {
				prisma.$queryRaw.mockClear();
				await alice.get(path, spoof);
				await as("bob-token").get(path, spoof);

				const owners = prisma.$queryRaw.mock.calls.map(([sql]) => sql.values[0]);

				expect(owners, path).toEqual([ALICE.id, BOB.id]);
			}
		});

		it.each([
			["/memos/by-url", {}],
			["/memos/by-url", { url: "nope" }],
			["/memos/same-path", { url: "" }],
			["/memos/candidates", {}],
			["/memos/candidates", { limit: "501" }],
			["/memos/domains", { isWish: "maybe" }],
			["/memos/0", {}],
			["/memos/abc", {}],
		])("잘못된 쿼리 %s %j는 400 invalid_query", async (path, query) => {
			const response = await alice.get(path, query);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_query" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("공개 메모 수는 토큰 없이 부르고 { data: number }로 답한다", async () => {
			const response = await http().get("/public/memo-count");

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ data: 42 });
		});
	});
});
