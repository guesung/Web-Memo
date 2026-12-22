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

const ROW = { id: 1, name: "work", user_id: ALICE.id, color: null, memo_count: 0 };

describe("카테고리 API", () => {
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
		post: (path: string, body?: object) =>
			http().post(path).send(body).set("Authorization", `Bearer ${token}`),
		put: (path: string, body?: object) =>
			http().put(path).send(body).set("Authorization", `Bearer ${token}`),
		patch: (path: string, body?: object) =>
			http().patch(path).send(body).set("Authorization", `Bearer ${token}`),
		delete: (path: string) =>
			http().delete(path).set("Authorization", `Bearer ${token}`),
	});
	const alice = as("alice-token");

	it.each([
		["get", "/categories"],
		["post", "/categories"],
		["put", "/categories"],
		["patch", "/categories/1"],
		["delete", "/categories/1"],
	] as const)("%s %s: 토큰이 없으면 401이고 DB를 건드리지 않는다", async (method, path) => {
		const response = await http()[method](path);

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: "unauthorized" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("읽기·쓰기 응답은 { data: 행 배열 }이다(원본 supabase-js의 data와 같은 모양)", async () => {
		expect((await alice.get("/categories")).body).toEqual({ data: [ROW] });

		const created = await alice.post("/categories", { name: "work" });

		expect(created.status).toBe(201);
		expect(created.body).toEqual({ data: [ROW] });
		expect((await alice.patch("/categories/1", { color: "#fff" })).body).toEqual({ data: [ROW] });
		expect((await alice.delete("/categories/1")).body).toEqual({ data: [ROW] });
		expect((await alice.put("/categories", [{ name: "a" }])).body).toEqual({ data: [ROW] });
	});

	it("모든 쿼리는 토큰의 사용자로 걸러진다 — 본문의 user_id는 무시된다", async () => {
		const spoof = { name: "x", user_id: BOB.id, memo_count: 9 };

		for (const send of [
			(client: ReturnType<typeof as>) => client.get("/categories"),
			(client: ReturnType<typeof as>) => client.post("/categories", spoof),
			(client: ReturnType<typeof as>) => client.put("/categories", [spoof]),
			(client: ReturnType<typeof as>) => client.patch("/categories/1", spoof),
			(client: ReturnType<typeof as>) => client.delete("/categories/1"),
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
		["POST", {}],
		["POST", { name: "" }],
		["POST", { name: 1 }],
		["POST", { name: "a", color: 1 }],
		["POST", { name: "a".repeat(101) }],
		["PATCH", { name: "" }],
		["PATCH", { color: 1 }],
	])("잘못된 본문 %s %j는 400 invalid_body", async (method, body) => {
		const response =
			method === "POST"
				? await alice.post("/categories", body)
				: await alice.patch("/categories/1", body);

		expect(response.status).toBe(400);
		expect(response.body).toMatchObject({ error: "invalid_body" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("PATCH: 바꿀 필드가 없으면 400 invalid_category, 잘못된 id는 400 invalid_query", async () => {
		expect((await alice.patch("/categories/1", { foo: 1 })).body).toMatchObject({
			error: "invalid_category",
		});
		expect((await alice.patch("/categories/abc", { name: "x" })).body).toMatchObject({
			error: "invalid_query",
		});
		expect((await alice.delete("/categories/0")).status).toBe(400);
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it.each([
		["배열이 아님", { name: "a" }],
		["name 없음", [{ id: 1 }]],
		["id가 숫자가 아님", [{ id: "x", name: "a" }]],
	])("PUT: %s는 400", async (_name, body) => {
		const response = await alice.put("/categories", body as never);

		expect(response.status).toBe(400);
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("PUT: id가 겹치면 400 invalid_category", async () => {
		const response = await alice.put("/categories", [
			{ id: 1, name: "a" },
			{ id: 1, name: "b" },
		]);

		expect(response.status).toBe(400);
		expect(response.body).toMatchObject({ error: "invalid_category" });
	});

	it("같은 이름(UNIQUE)은 409 conflict, 그 밖의 DB 오류는 500이고 내부 정보를 싣지 않는다", async () => {
		prisma.$queryRaw.mockRejectedValueOnce({
			meta: { driverAdapterError: { cause: { kind: "UniqueConstraintViolation", originalCode: "23505" } } },
		});
		const duplicated = await alice.post("/categories", { name: "work" });

		expect(duplicated.status).toBe(409);
		expect(duplicated.body).toEqual({ error: "conflict" });

		prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));
		const failed = await alice.get("/categories");

		expect(failed.status).toBe(500);
		expect(failed.body).toEqual({ error: "internal_error" });
		expect(JSON.stringify(failed.body)).not.toContain("secret-host");
	});
});
