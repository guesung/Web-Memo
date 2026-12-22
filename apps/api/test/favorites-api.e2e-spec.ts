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

const ROW = { id: 1, user_id: ALICE.id, url: "https://a.com/p", page_key: "https://a.com/p", title: "t", favIconUrl: null };

describe("즐겨찾기 API", () => {
	let app: INestApplication;
	const prisma = {
		$queryRaw: vi.fn(async (_sql: Sql) => [{ row: ROW }]),
		$executeRaw: vi.fn(async (_sql: Sql) => 1),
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
		prisma.$executeRaw.mockClear();
	});

	const calls = () => [...prisma.$queryRaw.mock.calls, ...prisma.$executeRaw.mock.calls];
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
		delete: (path: string, query: Record<string, string> = {}) =>
			http().delete(path).query(query).set("Authorization", `Bearer ${token}`),
	});
	const alice = as("alice-token");

	it.each([
		["get", "/favorites"],
		["get", "/favorites/by-url?url=https://a.com"],
		["put", "/favorites"],
		["post", "/favorites"],
		["patch", "/favorites/1"],
		["delete", "/favorites/by-url?url=https://a.com"],
		["delete", "/favorites/1"],
	] as const)("%s %s: 토큰이 없으면 401이고 DB를 건드리지 않는다", async (method, path) => {
		const response = await http()[method](path);

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: "unauthorized" });
		expect(calls()).toHaveLength(0);
	});

	it("응답 모양: 목록은 배열, 단건·생성·수정은 객체, 단건 조회는 없으면 null, 쓰기만 하는 호출은 null이다", async () => {
		expect((await alice.get("/favorites")).body).toEqual({ data: [ROW] });
		expect((await alice.get("/favorites/by-url", { url: "https://a.com/p" })).body).toEqual({ data: ROW });

		const created = await alice.post("/favorites", { url: "https://a.com/p", title: "t" });

		expect(created.status).toBe(201);
		expect(created.body).toEqual({ data: ROW });
		expect((await alice.patch("/favorites/1", { url: "https://a.com/q", title: "t", previousUrl: "https://a.com/p" })).body).toEqual({ data: ROW });
		expect((await alice.put("/favorites", { favorites: [{ url: "https://a.com/p", title: "t" }] })).body).toEqual({ data: null });
		expect((await alice.delete("/favorites/by-url", { url: "https://a.com/p" })).body).toEqual({ data: null });
		expect((await alice.delete("/favorites/1")).body).toEqual({ data: null });

		prisma.$queryRaw.mockResolvedValueOnce([]);
		expect((await alice.get("/favorites/by-url", { url: "https://zzz.com" })).body).toEqual({ data: null });
	});

	it("없거나 남의 즐겨찾기를 수정하면 404 not_found", async () => {
		prisma.$queryRaw.mockResolvedValueOnce([]);

		const response = await alice.patch("/favorites/9", { url: "https://a.com/q", title: "t", previousUrl: "https://a.com/p" });

		expect(response.status).toBe(404);
		expect(response.body).toEqual({ error: "not_found" });
	});

	it("모든 쿼리는 토큰의 사용자로 걸러진다 — 본문의 user_id는 무시된다", async () => {
		const spoof = { url: "https://a.com/p", title: "t", user_id: BOB.id, page_key: "hack" };

		for (const send of [
			(client: ReturnType<typeof as>) => client.get("/favorites"),
			(client: ReturnType<typeof as>) => client.get("/favorites/by-url", { url: "https://a.com/p" }),
			(client: ReturnType<typeof as>) => client.post("/favorites", spoof),
			(client: ReturnType<typeof as>) => client.put("/favorites", { favorites: [spoof] }),
			(client: ReturnType<typeof as>) => client.patch("/favorites/1", { ...spoof, previousUrl: "https://a.com/p" }),
			(client: ReturnType<typeof as>) => client.delete("/favorites/by-url", { url: "https://a.com/p" }),
			(client: ReturnType<typeof as>) => client.delete("/favorites/1"),
		]) {
			prisma.$queryRaw.mockClear();
			prisma.$executeRaw.mockClear();
			await send(alice);
			await send(as("bob-token"));

			const sent = calls().map(([sql]) => (sql as Sql).values.join("|"));

			expect(sent[0]).toContain(ALICE.id);
			expect(sent[0]).not.toContain(BOB.id);
			expect(sent[1]).toContain(BOB.id);
			expect(sent[1]).not.toContain(ALICE.id);
			expect(sent[0]).not.toContain("hack");
		}
	});

	it.each([
		["POST", {}],
		["POST", { url: "https://a.com" }],
		["POST", { url: "", title: "t" }],
		["POST", { url: "https://a.com", title: 1 }],
		["PATCH", { url: "https://a.com", title: "t" }],
		["PUT", {}],
		["PUT", { favorites: "x" }],
		["PUT", { favorites: [{ url: "https://a.com" }] }],
		["PUT", { favorites: [{ url: "https://a.com", title: "t", createdAt: "yesterday" }] }],
	])("잘못된 본문 %s %j는 400 invalid_body", async (method, body) => {
		const response =
			method === "POST"
				? await alice.post("/favorites", body)
				: method === "PUT"
					? await alice.put("/favorites", body)
					: await alice.patch("/favorites/1", body);

		expect(response.status).toBe(400);
		expect(response.body).toMatchObject({ error: "invalid_body" });
		expect(calls()).toHaveLength(0);
	});

	it("주소 형식이 아니면 400 invalid_favorite, 잘못된 쿼리·id는 400 invalid_query", async () => {
		expect((await alice.post("/favorites", { url: "nope", title: "t" })).body).toMatchObject({
			error: "invalid_favorite",
		});
		expect((await alice.put("/favorites", { favorites: [{ url: "nope", title: "t" }] })).body).toMatchObject({
			error: "invalid_favorite",
		});
		expect((await alice.get("/favorites/by-url")).body).toMatchObject({ error: "invalid_query" });
		expect((await alice.delete("/favorites/by-url", { url: "nope" })).body).toMatchObject({
			error: "invalid_query",
		});
		expect((await alice.delete("/favorites/abc")).body).toMatchObject({ error: "invalid_query" });
		expect(calls()).toHaveLength(0);
	});

	it("같은 페이지가 이미 있으면(UNIQUE) 409 favorite_duplicate, 그 밖의 DB 오류는 500이고 내부 정보를 싣지 않는다", async () => {
		prisma.$queryRaw.mockRejectedValueOnce({
			meta: { driverAdapterError: { cause: { kind: "UniqueConstraintViolation", originalCode: "23505" } } },
		});
		const duplicated = await alice.post("/favorites", { url: "https://a.com/p", title: "t" });

		expect(duplicated.status).toBe(409);
		expect(duplicated.body).toEqual({ error: "favorite_duplicate" });

		prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));
		const failed = await alice.get("/favorites");

		expect(failed.status).toBe(500);
		expect(failed.body).toEqual({ error: "internal_error" });
		expect(JSON.stringify(failed.body)).not.toContain("secret-host");
	});
});
