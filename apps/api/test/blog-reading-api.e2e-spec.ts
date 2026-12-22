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

describe("블로그 정주행 API", () => {
	let app: INestApplication;
	const RESULT = { items: [], nextCursor: null };
	const prisma = { $queryRaw: vi.fn(async (_sql: Sql): Promise<unknown[]> => [{ result: RESULT }]) };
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
	});
	const alice = as("alice-token");
	const sqlError = (code: string, message: string) => ({
		meta: { driverAdapterError: { cause: { kind: "postgres", code, message } } },
	});

	it.each([
		["post", "/blog-reading/page"],
		["get", "/blog-reading/summary"],
		["put", "/blog-reading/subscriptions/toss"],
		["post", "/blog-reading/sync-requests"],
	] as const)("%s %s: 토큰이 없으면 401이고 DB를 건드리지 않는다", async (method, path) => {
		const response = await http()[method](path);

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: "unauthorized" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("응답은 { data: 원본 RPC의 jsonb }이다", async () => {
		expect((await alice.post("/blog-reading/page", {})).body).toEqual({ data: RESULT });
		expect((await alice.get("/blog-reading/summary")).body).toEqual({ data: RESULT });
		expect((await alice.put("/blog-reading/subscriptions/toss", { active: true })).body).toEqual({ data: RESULT });
		expect((await alice.post("/blog-reading/sync-requests", { blogId: "toss" })).status).toBe(200);
	});

	it("격리: 모든 호출은 토큰의 사용자만 DB 함수에 넘기고 본문의 user_id는 무시된다", async () => {
		const spoof = { user_id: BOB.id, userId: BOB.id };

		for (const send of [
			(client: ReturnType<typeof as>) => client.post("/blog-reading/page", spoof),
			(client: ReturnType<typeof as>) => client.get("/blog-reading/summary"),
			(client: ReturnType<typeof as>) => client.put("/blog-reading/subscriptions/toss", { active: false, ...spoof }),
			(client: ReturnType<typeof as>) => client.post("/blog-reading/sync-requests", { blogId: "toss", ...spoof }),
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
		["page: pageSize가 정수가 아님", "post", "/blog-reading/page", { pageSize: "30" }],
		["page: cursor가 객체가 아님", "post", "/blog-reading/page", { cursor: "abc" }],
		["page: catalogVersion이 시각이 아님", "post", "/blog-reading/page", { catalogVersion: "yesterday" }],
		["page: sort가 문자열이 아님", "post", "/blog-reading/page", { sort: 1 }],
		["구독: active가 불리언이 아님", "put", "/blog-reading/subscriptions/toss", { active: "yes" }],
		["구독: active 없음", "put", "/blog-reading/subscriptions/toss", {}],
		["수집 재개: blogId 없음", "post", "/blog-reading/sync-requests", {}],
	] as const)("잘못된 본문(%s)은 400 invalid_body", async (_name, method, path, body) => {
		const response = await alice[method](path, body);

		expect(response.status).toBe(400);
		expect(response.body).toMatchObject({ error: "invalid_body" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("너무 긴 blogId는 400 invalid_request(invalid_blog_id)", async () => {
		const response = await alice.put(`/blog-reading/subscriptions/${"a".repeat(65)}`, { active: true });

		expect(response.status).toBe(400);
		expect(response.body).toEqual({ error: "invalid_request", message: "invalid_blog_id" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("DB 함수의 입력 거절(22023)은 400 invalid_request이고 이유 문구를 싣는다 — 클라이언트가 invalid_cursor로 목록을 다시 불러온다", async () => {
		prisma.$queryRaw.mockRejectedValueOnce(sqlError("22023", "invalid_cursor"));
		const response = await alice.post("/blog-reading/page", { cursor: { blogId: "x" } });

		expect(response.status).toBe(400);
		expect(response.body).toEqual({ error: "invalid_request", message: "invalid_cursor" });
	});

	it("구독하지 않은 블로그의 수집 재개는 403 subscription_required", async () => {
		prisma.$queryRaw.mockRejectedValueOnce(sqlError("42501", "subscription_required"));
		const response = await alice.post("/blog-reading/sync-requests", { blogId: "toss" });

		expect(response.status).toBe(403);
		expect(response.body).toEqual({ error: "subscription_required" });
	});

	it("DB 권한 부족(42501 permission denied)은 403이 아니라 500이고 내부 정보를 싣지 않는다", async () => {
		prisma.$queryRaw.mockRejectedValueOnce(sqlError("42501", "permission denied for function secret_fn"));
		const response = await alice.post("/blog-reading/sync-requests", { blogId: "toss" });

		expect(response.status).toBe(500);
		expect(response.body).toEqual({ error: "internal_error" });
		expect(JSON.stringify(response.body)).not.toContain("secret_fn");
	});

	it("그 밖의 DB 오류는 500이고 내부 정보를 싣지 않는다", async () => {
		prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));
		const failed = await alice.get("/blog-reading/summary");

		expect(failed.status).toBe(500);
		expect(failed.body).toEqual({ error: "internal_error" });
		expect(JSON.stringify(failed.body)).not.toContain("secret-host");
	});
});
