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

describe("알림 API(알림 설정·푸시 토큰·알림 시각)", () => {
	let app: INestApplication;
	const SCHEDULE = { id: 1, notifyTime: "08:00:00", isEnabled: true };
	const prisma = {
		$queryRaw: vi.fn(async (_sql: Sql): Promise<unknown[]> => [{ row: SCHEDULE }]),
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
	const dbCalls = () => [...prisma.$queryRaw.mock.calls, ...prisma.$executeRaw.mock.calls];
	const sqlError = (code: string, kind = "postgres") => ({
		meta: { driverAdapterError: { cause: { kind, code, originalCode: code } } },
	});

	it.each([
		["get", "/notification-settings"],
		["put", "/notification-settings"],
		["put", "/push-tokens"],
		["delete", "/push-tokens?token=t"],
		["get", "/notification-schedules"],
		["post", "/notification-schedules"],
		["patch", "/notification-schedules/1"],
		["delete", "/notification-schedules/1"],
	] as const)("%s %s: 토큰이 없으면 401이고 DB를 건드리지 않는다", async (method, path) => {
		const response = await http()[method](path);

		expect(response.status).toBe(401);
		expect(response.body).toEqual({ error: "unauthorized" });
		expect(dbCalls()).toHaveLength(0);
	});

	describe("알림 설정", () => {
		it("GET: { data: { timezone } }, 행이 없으면 { data: null }", async () => {
			prisma.$queryRaw.mockResolvedValueOnce([{ row: { timezone: "Asia/Seoul" } }]);
			expect((await alice.get("/notification-settings")).body).toEqual({
				data: { timezone: "Asia/Seoul" },
			});

			prisma.$queryRaw.mockResolvedValueOnce([]);
			expect((await alice.get("/notification-settings")).body).toEqual({ data: null });
		});

		it("PUT: { data: null }이고 사용자는 토큰의 사용자다", async () => {
			const response = await alice.put("/notification-settings", {
				timezone: "Asia/Seoul",
				user_id: BOB.id,
			});

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ data: null });
			expect(prisma.$executeRaw.mock.calls[0][0].values).toEqual([ALICE.id, "Asia/Seoul"]);
		});

		it.each([
			["없음", {}],
			["이름이 아님", { timezone: "Mars/Base" }],
			["숫자", { timezone: 9 }],
		])("PUT: 잘못된 시간대(%s)는 400 invalid_body", async (_name, body) => {
			const response = await alice.put("/notification-settings", body);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_body" });
			expect(dbCalls()).toHaveLength(0);
		});
	});

	describe("푸시 토큰", () => {
		it("PUT: 저장되면 { data: null }이고 사용자는 토큰의 사용자다", async () => {
			prisma.$queryRaw.mockResolvedValueOnce([{ id: 1 }]);

			const response = await alice.put("/push-tokens", {
				token: "ExponentPushToken[abc]",
				platform: "ios",
				user_id: BOB.id,
			});

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ data: null });
			expect(prisma.$queryRaw.mock.calls[0][0].values).not.toContain(BOB.id);
			expect(prisma.$queryRaw.mock.calls[0][0].values).toContain(ALICE.id);
		});

		it("PUT: 이미 다른 사용자의 토큰이면 409 push_token_taken", async () => {
			prisma.$queryRaw.mockResolvedValueOnce([]);

			const response = await as("bob-token").put("/push-tokens", {
				token: "ExponentPushToken[abc]",
				platform: "android",
			});

			expect(response.status).toBe(409);
			expect(response.body).toEqual({ error: "push_token_taken" });
		});

		it.each([
			["token 없음", { platform: "ios" }],
			["token이 비어 있음", { token: "", platform: "ios" }],
			["token이 너무 김", { token: "a".repeat(513), platform: "ios" }],
			["platform 없음", { token: "t" }],
			["platform이 숫자", { token: "t", platform: 1 }],
		])("PUT: 잘못된 본문(%s)은 400 invalid_body", async (_name, body) => {
			const response = await alice.put("/push-tokens", body);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_body" });
			expect(dbCalls()).toHaveLength(0);
		});

		it("DELETE: 토큰과 사용자로 좁혀 지우고, 없어도 { data: null }", async () => {
			prisma.$queryRaw.mockResolvedValueOnce([]);

			const response = await alice.delete(
				`/push-tokens?token=${encodeURIComponent("ExponentPushToken[abc]")}`,
			);

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ data: null });
			expect(prisma.$queryRaw.mock.calls[0][0].values).toEqual(["ExponentPushToken[abc]", ALICE.id]);
		});

		it("DELETE: token이 없거나 너무 길면 400 invalid_query", async () => {
			for (const path of ["/push-tokens", "/push-tokens?token=", `/push-tokens?token=${"a".repeat(513)}`, "/push-tokens?token=a&token=b"]) {
				const response = await alice.delete(path);

				expect(response.status).toBe(400);
				expect(response.body).toMatchObject({ error: "invalid_query" });
			}

			expect(dbCalls()).toHaveLength(0);
		});
	});

	describe("알림 시각", () => {
		it("GET: { data: [{ id, notifyTime, isEnabled }] }", async () => {
			expect((await alice.get("/notification-schedules")).body).toEqual({ data: [SCHEDULE] });
		});

		it("POST: 201 { data: null }이고 사용자는 토큰의 사용자다", async () => {
			const response = await alice.post("/notification-schedules", {
				notifyTime: "08:30:00",
				user_id: BOB.id,
				isEnabled: false,
			});

			expect(response.status).toBe(201);
			expect(response.body).toEqual({ data: null });
			expect(prisma.$executeRaw.mock.calls[0][0].values).toEqual([ALICE.id, "08:30:00"]);
		});

		it("PATCH·DELETE: 200 { data: null }이고 id와 토큰의 사용자로 좁힌다", async () => {
			expect((await alice.patch("/notification-schedules/3", { isEnabled: false })).body).toEqual({ data: null });
			expect((await alice.patch("/notification-schedules/3", { notifyTime: "09:00" })).body).toEqual({ data: null });
			expect((await alice.delete("/notification-schedules/3")).body).toEqual({ data: null });

			for (const [sql] of prisma.$executeRaw.mock.calls) {
				expect(sql.values).toContain("3");
				expect(sql.values).toContain(ALICE.id);
				expect(sql.values).not.toContain(BOB.id);
			}
		});

		it("격리: 같은 요청도 사용자마다 자기 id로만 쿼리한다", async () => {
			for (const send of [
				(client: ReturnType<typeof as>) => client.get("/notification-schedules"),
				(client: ReturnType<typeof as>) => client.post("/notification-schedules", { notifyTime: "08:00" }),
				(client: ReturnType<typeof as>) => client.patch("/notification-schedules/1", { isEnabled: true }),
				(client: ReturnType<typeof as>) => client.delete("/notification-schedules/1"),
			]) {
				prisma.$queryRaw.mockClear();
				prisma.$executeRaw.mockClear();
				await send(alice);
				await send(as("bob-token"));

				const calls = dbCalls().map(([sql]) => sql.values.join("|"));

				expect(calls[0]).toContain(ALICE.id);
				expect(calls[0]).not.toContain(BOB.id);
				expect(calls[1]).toContain(BOB.id);
				expect(calls[1]).not.toContain(ALICE.id);
			}
		});

		it.each([
			["notifyTime 없음", {}],
			["형식이 아님", { notifyTime: "8시" }],
			["24시", { notifyTime: "24:00" }],
			["분이 범위 밖", { notifyTime: "08:60" }],
		])("POST: 잘못된 본문(%s)은 400 invalid_body", async (_name, body) => {
			const response = await alice.post("/notification-schedules", body);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({ error: "invalid_body" });
			expect(dbCalls()).toHaveLength(0);
		});

		it("PATCH: 바꿀 필드가 없으면 400 invalid_notification_schedule, 형식 오류·잘못된 id는 400", async () => {
			expect((await alice.patch("/notification-schedules/1", {})).body).toMatchObject({
				error: "invalid_notification_schedule",
			});
			expect((await alice.patch("/notification-schedules/1", { isEnabled: null })).body).toMatchObject({
				error: "invalid_body",
			});
			expect((await alice.patch("/notification-schedules/1", { notifyTime: "x" })).body).toMatchObject({
				error: "invalid_body",
			});
			expect((await alice.patch("/notification-schedules/abc", { isEnabled: true })).body).toMatchObject({
				error: "invalid_query",
			});
			expect((await alice.delete("/notification-schedules/0")).status).toBe(400);
			expect(dbCalls()).toHaveLength(0);
		});

		it("같은 시각은 409 schedule_duplicate, 5개 초과는 409 schedule_limit_reached", async () => {
			prisma.$executeRaw.mockRejectedValueOnce(sqlError("23505", "UniqueConstraintViolation"));
			const duplicated = await alice.post("/notification-schedules", { notifyTime: "08:00" });

			expect(duplicated.status).toBe(409);
			expect(duplicated.body).toEqual({ error: "schedule_duplicate" });

			prisma.$executeRaw.mockRejectedValueOnce(sqlError("23514"));
			const full = await alice.post("/notification-schedules", { notifyTime: "09:00" });

			expect(full.status).toBe(409);
			expect(full.body).toEqual({ error: "schedule_limit_reached" });

			prisma.$executeRaw.mockRejectedValueOnce(sqlError("23505", "UniqueConstraintViolation"));
			expect(
				(await alice.patch("/notification-schedules/1", { notifyTime: "08:00" })).body,
			).toEqual({ error: "schedule_duplicate" });
		});
	});

	it("DB 오류는 500이고 내부 정보를 싣지 않는다", async () => {
		prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));
		const failed = await alice.get("/notification-schedules");

		expect(failed.status).toBe(500);
		expect(failed.body).toEqual({ error: "internal_error" });
		expect(JSON.stringify(failed.body)).not.toContain("secret-host");
	});
});
