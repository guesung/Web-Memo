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
		["GET", "/memos/trash"],
		["GET", "/memos/1"],
		["POST", "/memos"],
		["PUT", "/memos"],
		["PATCH", "/memos/1"],
		["DELETE", "/memos"],
		["POST", "/memos/restore"],
		["DELETE", "/memos/permanent"],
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
			expect((await alice.get("/memos/trash")).body).toEqual({ data: [MEMO_ROW] });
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
				"/memos/trash",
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

	describe("쓰기", () => {
		it("POST /memos: 201 { data }, 본문의 user_id·page_key는 무시되고 서버 값이 저장된다", async () => {
			const response = await alice.post("/memos", {
				title: "t",
				url: "https://a.com/p?utm_source=x",
				memo: "m",
				user_id: BOB.id,
				page_key: "hack",
				is_public: true,
			});

			expect(response.status).toBe(201);
			expect(response.body).toEqual({ data: [MEMO_ROW] });

			const sql = prisma.$queryRaw.mock.calls[0]?.[0] as Sql;

			expect(JSON.parse(sql.values[0] as string)).toEqual({
				title: "t",
				url: "https://a.com/p?utm_source=x",
				memo: "m",
				user_id: ALICE.id,
				page_key: "https://a.com/p",
			});
		});

		it.each([
			[{}],
			[{ title: "t", url: "https://a.com" }],
			[{ title: 1, url: "https://a.com", memo: "" }],
			[{ title: "t", url: "https://a.com", memo: "", isWish: "yes" }],
			[{ title: "t", url: "https://a.com", memo: "", category_id: 0 }],
		])("POST /memos 잘못된 본문 %j는 400 invalid_body", async (body) => {
			const response = await alice.post("/memos", body);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_body" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("POST /memos: 주소 형식이 아닌 url은 400 invalid_memo", async () => {
			const response = await alice.post("/memos", { title: "t", url: "nope", memo: "" });

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_memo" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("PATCH /memos/:id: where에 id와 토큰의 사용자가 들어가고 id·user_id 필드는 버려진다", async () => {
			const response = await alice.patch("/memos/7", { title: "new", user_id: BOB.id, id: 1 });

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ data: [MEMO_ROW] });

			const sql = prisma.$queryRaw.mock.calls[0]?.[0] as Sql;

			expect(sql.text).toContain("t.user_id = $3::uuid");
			expect(sql.values).toEqual([JSON.stringify({ title: "new" }), "7", ALICE.id]);
		});

		it("PATCH /memos/:id: 바꿀 필드가 없으면 400, 잘못된 id도 400", async () => {
			expect((await alice.patch("/memos/7", { foo: 1 })).body).toMatchObject({
				error: "invalid_memo",
			});
			expect((await alice.patch("/memos/abc", { title: "x" })).status).toBe(400);
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("PUT /memos: 배열을 받아 모든 행의 소유자를 토큰의 사용자로 덮는다", async () => {
			const response = await alice.put("/memos", [
				{ id: 1, title: "a", url: "https://a.com", memo: "", user_id: BOB.id, category: { id: 3 } },
			] as never);

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ data: [MEMO_ROW] });

			const sql = prisma.$queryRaw.mock.calls[0]?.[0] as Sql;
			const [row] = JSON.parse(sql.values[0] as string);

			expect(row).toMatchObject({ id: 1, user_id: ALICE.id, category_id: 3 });
			expect(row).not.toHaveProperty("category");
			expect(sql.values[1]).toBe(ALICE.id);
		});

		it.each([
			["배열이 아님", { id: 1 }],
			["id가 숫자가 아님", [{ id: "x" }]],
			["category.id가 없음", [{ id: 1, category: {} }]],
		])("PUT /memos %s는 400", async (_name, body) => {
			const response = await alice.put("/memos", body as never);

			expect(response.status).toBe(400);
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("PUT /memos: 같은 id가 두 번이면 400 invalid_memo", async () => {
			const response = await alice.put("/memos", [{ id: 1 }, { id: 1 }] as never);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_memo" });
		});

		it("DB의 제약 위반(없는 카테고리 등)은 400 invalid_memo, 그 밖의 오류는 500이고 내부 정보를 싣지 않는다", async () => {
			prisma.$queryRaw.mockRejectedValueOnce({
				meta: { driverAdapterError: { cause: { kind: "ForeignKeyConstraintViolation", originalCode: "23503" } } },
			});
			const invalid = await alice.post("/memos", { title: "t", url: "https://a.com", memo: "", category_id: 9 });

			expect(invalid.status).toBe(400);
			expect(invalid.body).toMatchObject({ error: "invalid_memo" });

			prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));
			const failed = await alice.post("/memos", { title: "t", url: "https://a.com", memo: "" });

			expect(failed.status).toBe(500);
			expect(failed.body).toEqual({ error: "internal_error" });
			expect(JSON.stringify(failed.body)).not.toContain("secret-host");
		});
	});

	describe("휴지통", () => {
		it.each([
			["DELETE", "/memos", "deleted_at = now()"],
			["POST", "/memos/restore", "deleted_at = null"],
			["DELETE", "/memos/permanent", "delete from memo.memo"],
		] as const)("%s %s: id 목록과 토큰의 사용자로 좁힌다", async (method, path, fragment) => {
			const send = method === "POST" ? alice.post : alice.delete;
			const response = await send(path, { ids: [1, 2], userId: BOB.id });

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ data: [MEMO_ROW] });

			const sql = prisma.$queryRaw.mock.calls[0]?.[0] as Sql;

			expect(sql.text.replace(/\s+/g, " ")).toContain(fragment);
			expect(sql.values).toEqual([ALICE.id, "1", "2"]);
		});

		it("영구 삭제는 휴지통에 있는 행만 대상으로 한다", async () => {
			await alice.delete("/memos/permanent", { ids: [1] });

			const sql = prisma.$queryRaw.mock.calls[0]?.[0] as Sql;

			expect(sql.text).toContain("t.deleted_at is not null");
		});

		it.each([
			[{}],
			[{ ids: "1" }],
			[{ ids: ["a"] }],
			[{ ids: [0] }],
			[{ ids: [1.5] }],
			[{ ids: Array.from({ length: 501 }, (_, index) => index + 1) }],
		])("잘못된 ids %j는 400 invalid_body", async (body) => {
			for (const response of [
				await alice.delete("/memos", body),
				await alice.post("/memos/restore", body),
				await alice.delete("/memos/permanent", body),
			]) {
				expect(response.status).toBe(400);
				expect(response.body).toMatchObject({ error: "invalid_body" });
			}
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("빈 ids는 아무것도 하지 않고 빈 결과", async () => {
			const response = await alice.delete("/memos", { ids: [] });

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ data: [] });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});
	});
});
