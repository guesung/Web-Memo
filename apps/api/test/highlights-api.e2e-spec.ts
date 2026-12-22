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

const ROW = {
	id: 1,
	user_id: ALICE.id,
	url: "https://a.com/p",
	page_key: "https://a.com/p",
	exact_text: "hello",
	color: "yellow",
};
const LINK = { memo_id: 5, highlight_id: 1, user_id: ALICE.id, memo: { id: 5, memo: "m", deleted_at: null } };

describe("하이라이트 API", () => {
	let app: INestApplication;
	const prisma = {
		$queryRaw: vi.fn(async (sql: Sql) => {
			const text = sql.text.replace(/\s+/g, " ");

			if (text.includes("count(*)::int as count from memo.highlight h where h.user_id = $1::uuid and h.url")) {
				return [{ url: "https://a.com/p", count: 2 }];
			}
			if (text.includes("select h.page_key, count(*)")) return [{ page_key: "https://a.com/p", count: 2 }];
			if (text.includes("select h.url from memo.highlight")) return [];
			if (text.includes("memo.create_memo_from_highlight_for_user")) {
				return [{ result: { memo_id: 5, highlight_id: 1, created: true, deleted_at: null } }];
			}
			if (text.includes("highlight_memo_source")) return [{ row: LINK }];

			return [{ row: ROW }];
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
		patch: (path: string, body?: object) =>
			http().patch(path).send(body).set("Authorization", `Bearer ${token}`),
		delete: (path: string, query: Record<string, string> = {}) =>
			http().delete(path).query(query).set("Authorization", `Bearer ${token}`),
	});
	const alice = as("alice-token");

	const ROUTES = [
		["get", "/highlights"],
		["get", "/highlights/by-url?url=https://a.com"],
		["post", "/highlights/by-urls"],
		["post", "/highlights/counts"],
		["post", "/highlights/counts-by-page-keys"],
		["get", "/highlights/1"],
		["post", "/highlights"],
		["patch", "/highlights/1"],
		["delete", "/highlights/1"],
		["post", "/highlight-memos"],
		["post", "/highlight-memos/by-highlights"],
		["post", "/highlight-memos/by-memos"],
	] as const;

	describe("인증", () => {
		it.each(ROUTES)("%s %s: 토큰이 없으면 401이고 DB를 건드리지 않는다", async (method, path) => {
			const response = await http()[method](path);

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ error: "unauthorized" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("거절된 토큰도 401", async () => {
			const response = await as("forged").get("/highlights");

			expect(response.status).toBe(401);
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});
	});

	describe("응답 모양", () => {
		it("목록·페이지·쓰기는 배열, 단건은 객체 또는 null, 집계는 { url|page_key, count } 배열이다", async () => {
			expect((await alice.get("/highlights")).body).toEqual({ data: [ROW] });
			expect((await alice.get("/highlights/by-url", { url: "https://a.com/p" })).body).toEqual({ data: [ROW] });
			expect((await alice.post("/highlights/by-urls", { urls: ["https://a.com/p"] })).body).toEqual({ data: [ROW] });
			expect((await alice.get("/highlights/1")).body).toEqual({ data: ROW });
			expect((await alice.patch("/highlights/1", { note: "n" })).body).toEqual({ data: [ROW] });
			expect((await alice.delete("/highlights/1")).body).toEqual({ data: [ROW] });
			expect((await alice.post("/highlights/counts", { urls: ["https://a.com/p"] })).body).toEqual({
				data: [{ url: "https://a.com/p", count: 2 }],
			});
			expect(
				(await alice.post("/highlights/counts-by-page-keys", { pageKeys: ["https://a.com/p"] })).body,
			).toEqual({ data: [{ page_key: "https://a.com/p", count: 2 }] });

			const created = await alice.post("/highlights", { url: "https://a.com/p", exact_text: "hello" });

			expect(created.status).toBe(201);
			expect(created.body).toEqual({ data: [ROW] });
		});

		it("없거나 남의 하이라이트: 단건은 null, 수정·삭제는 빈 배열(404가 아니다)", async () => {
			prisma.$queryRaw.mockResolvedValueOnce([]);
			expect((await alice.get("/highlights/9")).body).toEqual({ data: null });
			prisma.$queryRaw.mockResolvedValueOnce([]);
			expect((await alice.patch("/highlights/9", { note: "x" })).body).toEqual({ data: [] });
			prisma.$queryRaw.mockResolvedValueOnce([]);
			expect((await alice.delete("/highlights/9")).body).toEqual({ data: [] });
		});
	});

	describe("격리", () => {
		it("모든 쿼리는 토큰의 사용자로 걸러진다 — 요청의 userId·user_id는 무시된다", async () => {
			const spoof = { userId: BOB.id, user_id: BOB.id, page_key: "hack" };
			const sends: ((client: ReturnType<typeof as>) => Promise<unknown>)[] = [
				(client) => client.get("/highlights", spoof),
				(client) => client.get("/highlights/by-url", { ...spoof, url: "https://a.com/p" }),
				(client) => client.post("/highlights/by-urls", { ...spoof, urls: ["https://a.com/p"] }),
				(client) => client.post("/highlights/counts", { ...spoof, urls: ["https://a.com/p"] }),
				(client) =>
					client.post("/highlights/counts-by-page-keys", { ...spoof, pageKeys: ["https://a.com/p"] }),
				(client) => client.get("/highlights/1", spoof),
				(client) => client.post("/highlights", { ...spoof, url: "https://a.com/p", exact_text: "x" }),
				(client) => client.patch("/highlights/1", { ...spoof, note: "n" }),
				(client) => client.delete("/highlights/1", spoof),
				(client) => client.post("/highlight-memos", { ...spoof, highlightId: 1, memo: "m" }),
				(client) => client.post("/highlight-memos/by-highlights", { ...spoof, ids: [1] }),
				(client) => client.post("/highlight-memos/by-memos", { ...spoof, ids: [1] }),
			];

			for (const send of sends) {
				prisma.$queryRaw.mockClear();
				await send(alice);
				await send(as("bob-token"));

				const first = prisma.$queryRaw.mock.calls[0]?.[0].values.join("|") ?? "";
				const second = prisma.$queryRaw.mock.calls.at(-1)?.[0].values.join("|") ?? "";

				expect(first).toContain(ALICE.id);
				expect(first).not.toContain(BOB.id);
				expect(first).not.toContain("hack");
				expect(second).toContain(BOB.id);
				expect(second).not.toContain(ALICE.id);
			}
		});
	});

	describe("검증", () => {
		it.each([
			["/highlights/by-url", {}],
			["/highlights/by-url", { url: "nope" }],
			["/highlights", { limit: "0" }],
			["/highlights", { limit: "101" }],
			["/highlights", { color: "red" }],
			["/highlights", { cursorId: "5" }],
			["/highlights", { cursorValue: "2026-01-01T00:00:00Z" }],
			["/highlights/0", {}],
			["/highlights/abc", {}],
		])("잘못된 쿼리 %s %j는 400 invalid_query", async (path, query) => {
			const response = await alice.get(path, query);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_query" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it.each([
			[{}],
			[{ url: "https://a.com" }],
			[{ exact_text: "x" }],
			[{ url: "https://a.com", exact_text: "" }],
			[{ url: "https://a.com", exact_text: "x", color: "red" }],
			[{ url: "https://a.com", exact_text: "x", text_position_start: -1 }],
			[{ url: "https://a.com", exact_text: "x", text_position_start: 1.5 }],
			[{ url: "https://a.com", exact_text: "x", note: 1 }],
		])("POST /highlights 잘못된 본문 %j는 400 invalid_body", async (body) => {
			const response = await alice.post("/highlights", body);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_body" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("POST /highlights: 주소 형식이 아닌 url은 400 invalid_highlight", async () => {
			const response = await alice.post("/highlights", { url: "nope", exact_text: "x" });

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_highlight" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("POST /highlights: 본문의 user_id·page_key는 무시되고 서버 값이 저장된다", async () => {
			await alice.post("/highlights", {
				url: "https://a.com/p?utm_source=x",
				exact_text: "x",
				user_id: BOB.id,
				page_key: "hack",
			});

			const sql = prisma.$queryRaw.mock.calls[0]?.[0] as Sql;

			expect(JSON.parse(sql.values[0] as string)).toEqual({
				url: "https://a.com/p?utm_source=x",
				exact_text: "x",
				user_id: ALICE.id,
				page_key: "https://a.com/p",
			});
		});

		it.each([
			[{}],
			[{ color: "red" }],
			[{ note: 1 }],
			[{ scopeUrl: "" }],
		])("PATCH 잘못된 본문 %j는 400", async (body) => {
			const response = await alice.patch("/highlights/1", body);

			expect(response.status).toBe(400);
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("PATCH: scopeUrl만 있으면 바꿀 필드가 없어 400 invalid_highlight", async () => {
			const response = await alice.patch("/highlights/1", { scopeUrl: "https://a.com/p" });

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_highlight" });
		});

		it("PATCH: id·user_id·url 필드는 버려지고 where에 id와 토큰의 사용자가 들어간다", async () => {
			await alice.patch("/highlights/7", { note: "n", user_id: BOB.id, id: 1, url: "https://hack.com" });

			const sql = prisma.$queryRaw.mock.calls[0]?.[0] as Sql;

			expect(sql.text).toContain("t.user_id = $3::uuid");
			expect(sql.values).toEqual([JSON.stringify({ note: "n" }), "7", ALICE.id]);
		});

		it.each([
			["/highlights/by-urls", {}],
			["/highlights/by-urls", { urls: "https://a.com" }],
			["/highlights/by-urls", { urls: [1] }],
			["/highlights/by-urls", { urls: Array.from({ length: 501 }, () => "https://a.com") }],
			["/highlights/counts", {}],
			["/highlights/counts-by-page-keys", { pageKeys: [null] }],
		])("POST %s 잘못된 본문 %j는 400 invalid_body", async (path, body) => {
			const response = await alice.post(path, body);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_body" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("by-urls: 주소 형식이 아닌 항목이 있으면 400 invalid_highlight", async () => {
			const response = await alice.post("/highlights/by-urls", { urls: ["https://a.com", "nope"] });

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_highlight" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("DELETE: scopeUrl은 문자열 하나여야 한다", async () => {
			const response = await alice.delete("/highlights/1", { scopeUrl: "" });

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_query" });
		});

		it("DB의 제약 위반은 400, 그 밖의 오류는 500이고 내부 정보를 싣지 않는다", async () => {
			prisma.$queryRaw.mockRejectedValueOnce({
				meta: { driverAdapterError: { cause: { kind: "ForeignKeyConstraintViolation", originalCode: "23503" } } },
			});
			const invalid = await alice.post("/highlights", { url: "https://a.com", exact_text: "x" });

			expect(invalid.status).toBe(400);
			expect(invalid.body).toMatchObject({ error: "invalid_highlight" });

			prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));
			const failed = await alice.get("/highlights");

			expect(failed.status).toBe(500);
			expect(failed.body).toEqual({ error: "internal_error" });
			expect(JSON.stringify(failed.body)).not.toContain("secret-host");
		});
	});

	describe("하이라이트 메모", () => {
		it("POST /highlight-memos: 200 { data: { memo_id, highlight_id, created, deleted_at } }", async () => {
			const response = await alice.post("/highlight-memos", { highlightId: 1, memo: "m" });

			expect(response.status).toBe(200);
			expect(response.body).toEqual({
				data: { memo_id: 5, highlight_id: 1, created: true, deleted_at: null },
			});
		});

		it.each([
			[{}],
			[{ highlightId: 1 }],
			[{ highlightId: 0, memo: "m" }],
			[{ highlightId: "1", memo: "m" }],
			[{ highlightId: 1, memo: "" }],
			[{ highlightId: 1, memo: 1 }],
		])("POST /highlight-memos 잘못된 본문 %j는 400 invalid_body", async (body) => {
			const response = await alice.post("/highlight-memos", body);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_body" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("내 것이 아니거나 없는 하이라이트(P0002)는 404 highlight_not_found, 공백뿐인 메모(22023)는 400", async () => {
			prisma.$queryRaw.mockRejectedValueOnce({
				meta: { driverAdapterError: { cause: { originalCode: "P0002" } } },
			});
			const missing = await alice.post("/highlight-memos", { highlightId: 9, memo: "m" });

			expect(missing.status).toBe(404);
			expect(missing.body).toEqual({ error: "highlight_not_found" });

			prisma.$queryRaw.mockRejectedValueOnce({
				meta: { driverAdapterError: { cause: { originalCode: "22023" } } },
			});
			const blank = await alice.post("/highlight-memos", { highlightId: 1, memo: "  " });

			expect(blank.status).toBe(400);
			expect(blank.body).toMatchObject({ error: "invalid_highlight_memo" });
		});

		it("연결 조회는 { data: 연결 배열 }이고 ids 검증을 한다", async () => {
			expect((await alice.post("/highlight-memos/by-highlights", { ids: [1] })).body).toEqual({ data: [LINK] });
			expect((await alice.post("/highlight-memos/by-memos", { ids: [5] })).body).toEqual({ data: [LINK] });

			prisma.$queryRaw.mockClear();
			for (const body of [{}, { ids: "1" }, { ids: [0] }, { ids: [1.5] }, { ids: Array.from({ length: 501 }, (_, i) => i + 1) }]) {
				const response = await alice.post("/highlight-memos/by-highlights", body);

				expect(response.status).toBe(400);
				expect(response.body).toMatchObject({ error: "invalid_body" });
			}
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});
	});
});
