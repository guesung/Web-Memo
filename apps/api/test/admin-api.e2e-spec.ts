import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import type { Sql } from "../src/generated/prisma/internal/prismaNamespace.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const ADMIN = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "admin@test.co" };
const USER = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "user@test.co" };
const USERS_BY_TOKEN: Record<string, typeof ADMIN> = {
	"admin-token": ADMIN,
	"user-token": USER,
};

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

describe("관리자 API", () => {
	let app: INestApplication;
	const RESULT = { totalUsers: 3 };
	/** is_admin_for_user는 관리자 id에만 true, 나머지 *_for_user는 RESULT */
	const prisma = {
		$queryRaw: vi.fn(async (sql: Sql): Promise<unknown[]> => {
			if (normalize(sql.text).includes("is_admin_for_user")) {
				return [{ result: sql.values[0] === ADMIN.id }];
			}

			return [{ result: RESULT }];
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
	const as = (token: string) => (path: string) =>
		http().get(path).set("Authorization", `Bearer ${token}`);
	const admin = as("admin-token");
	const user = as("user-token");
	/** 관리자 RPC를 부른 횟수(관리자 판정 호출은 뺀다) */
	const rpcCalls = () =>
		prisma.$queryRaw.mock.calls.filter(
			([sql]) => !normalize(sql.text).includes("is_admin_for_user"),
		);

	const ADMIN_PATHS = [
		"/admin/stats",
		"/admin/user-growth",
		"/admin/active-users-stats",
		"/admin/ga-daily-metrics",
		"/admin/weekly-retention?weekStart=2026-12-12",
		"/admin/monthly-rewrite-rate",
		"/admin/users",
		"/admin/feedbacks",
		"/admin/feedbacks/7",
	];

	it.each(ADMIN_PATHS)("GET %s: 토큰이 없으면 401이고 DB를 건드리지 않는다", async (path) => {
		const response = await http().get(path);

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: "unauthorized" });
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("GET /admin/me: 토큰이 없으면 401", async () => {
		expect((await http().get("/admin/me")).status).toBe(401);
	});

	it.each(ADMIN_PATHS)("GET %s: 일반 사용자는 403이고 관리자 RPC를 부르지 않는다", async (path) => {
		const response = await user(path);

		expect(response.status).toBe(403);
		expect(response.body).toEqual({ error: "forbidden" });
		expect(rpcCalls()).toHaveLength(0);
	});

	it.each(ADMIN_PATHS)("GET %s: 관리자는 200 { data }", async (path) => {
		const response = await admin(path);

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ data: RESULT });
		expect(rpcCalls()).toHaveLength(1);
	});

	it("GET /admin/me: 관리자는 { data: true }, 일반 사용자는 403이 아니라 { data: false }", async () => {
		expect((await admin("/admin/me")).body).toEqual({ data: true });

		const response = await user("/admin/me");

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ data: false });
	});

	it("관리자 RPC는 토큰의 사용자만 넘긴다", async () => {
		await admin("/admin/stats");

		const [sql] = rpcCalls()[0];

		expect(sql.values[0]).toBe(ADMIN.id);
	});

	it("권한이 회수된 직후(가드 통과 뒤 원본 RPC가 거절)에도 403 forbidden이다", async () => {
		prisma.$queryRaw.mockImplementationOnce(async () => [{ result: true }]);
		prisma.$queryRaw.mockRejectedValueOnce({
			meta: {
				driverAdapterError: {
					cause: { kind: "postgres", code: "P0001", message: "Unauthorized: Admin access required" },
				},
			},
		});

		const response = await admin("/admin/stats");

		expect(response.status).toBe(403);
		expect(response.body).toEqual({ error: "forbidden" });
	});

	it("쿼리를 원본 RPC 인자로 넘긴다", async () => {
		await admin("/admin/user-growth?daysAgo=14&includeAdmin=true");
		await admin("/admin/feedbacks?searchQuery=버그&page=3&pageSize=10");

		expect(rpcCalls()[0][0].values).toEqual([ADMIN.id, 14, true]);
		expect(rpcCalls()[1][0].values).toEqual([ADMIN.id, "버그", 20, 10]);
	});

	it.each([
		"/admin/stats?includeAdmin=maybe",
		"/admin/user-growth?daysAgo=-1",
		"/admin/user-growth?daysAgo=99999",
		"/admin/ga-daily-metrics?days=abc",
		"/admin/weekly-retention",
		"/admin/weekly-retention?weekStart=2026-02-30",
		"/admin/weekly-retention?weekStart=2026-12-12&weeks=0",
		"/admin/feedbacks?page=0",
		"/admin/feedbacks?pageSize=101",
		"/admin/feedbacks/abc",
		"/admin/feedbacks/0",
	])("GET %s: 잘못된 파라미터는 400 invalid_query이고 RPC를 부르지 않는다", async (path) => {
		const response = await admin(path);

		expect(response.status).toBe(400);
		expect(response.body).toMatchObject({ error: "invalid_query" });
		expect(rpcCalls()).toHaveLength(0);
	});

	it("없는 피드백 id는 404가 아니라 { data: null }(원본과 같음)", async () => {
		prisma.$queryRaw.mockImplementationOnce(async () => [{ result: true }]);
		prisma.$queryRaw.mockImplementationOnce(async () => [{ result: null }]);

		const response = await admin("/admin/feedbacks/999");

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ data: null });
	});

	it("DB 오류는 500 internal_error이고 내부 정보를 싣지 않는다", async () => {
		prisma.$queryRaw.mockImplementationOnce(async () => [{ result: true }]);
		prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused 10.0.0.1"));

		const response = await admin("/admin/stats");

		expect(response.status).toBe(500);
		expect(response.body).toEqual({ error: "internal_error" });
	});

	it("관리자 판정 중 DB 오류는 관리자 아님(403)이 아니라 500", async () => {
		prisma.$queryRaw.mockRejectedValueOnce(new Error("db down"));

		const response = await admin("/admin/stats");

		expect(response.status).toBe(500);
		expect(response.body).toEqual({ error: "internal_error" });
	});
});
