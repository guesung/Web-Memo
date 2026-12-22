import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { WEBHOOK_SECRET_HEADER } from "../src/webhook/webhook-secret.guard.js";
import { TEST_ENV } from "./testEnv.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";
const PATH = "/jobs/weekly-memo-report";

// 모든 조회가 빈 결과를 돌려주는 가짜 DB. 컨트롤러·가드·본문 검사·서비스는 진짜다
const createPrisma = () => ({
	$queryRaw: vi.fn(async () => []),
	setting: { findMany: vi.fn(async () => []) },
	memo: { findMany: vi.fn(async () => []) },
	weeklyReportLog: {
		createMany: vi.fn(async (_args: { data: object[] }) => ({ count: 1 })),
		findMany: vi.fn(async () => []),
		count: vi.fn(async () => 0),
	},
});

const createApp = async (prisma: ReturnType<typeof createPrisma>) => {
	const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
		.overrideProvider(PrismaService)
		.useValue(prisma)
		.compile();
	const app = moduleRef.createNestApplication();

	await app.init();

	return app;
};

describe("POST /jobs/weekly-memo-report", () => {
	describe("RESEND_API_KEY가 없을 때", () => {
		let app: INestApplication;
		const prisma = createPrisma();

		beforeAll(async () => {
			delete process.env.RESEND_API_KEY;
			app = await createApp(prisma);
		});

		afterAll(async () => {
			await app.close();
		});

		const post = (body: object, secret: string | null = TEST_ENV.WEBHOOK_SECRET) => {
			const req = request(app.getHttpServer()).post(PATH);

			return secret === null ? req.send(body) : req.set(WEBHOOK_SECRET_HEADER, secret).send(body);
		};

		it("비밀 헤더가 없거나 틀리면 401이고 DB를 읽지 않는다", async () => {
			expect((await post({}, null)).status).toBe(401);
			expect((await post({}, "wrong")).status).toBe(401);
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("본문이 틀리면 400과 원본과 같은 error 코드를 돌려준다", async () => {
			const kind = await post({ kind: "daily" });
			const limit = await post({ kind: "resurface", resurfaceLimit: 0 });
			const requiresKind = await post({ resurfaceLimit: 3 });

			expect(kind.status).toBe(400);
			expect(kind.body).toEqual({ error: "invalid_kind" });
			expect(limit.body).toEqual({ error: "invalid_resurface_limit" });
			expect(requiresKind.body).toEqual({ error: "resurface_limit_requires_kind" });
		});

		it("테스트 모드는 정기 발송으로 바꾸지 않고 501로 거절한다", async () => {
			const response = await post({ mode: "test" });

			expect(response.status).toBe(501);
			expect(response.body).toEqual({ error: "test_mode_not_supported" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("키가 없으면 발송을 시도하지 않고 503으로 답한다", async () => {
			const response = await post({});

			expect(response.status).toBe(503);
			expect(response.body).toMatchObject({ error: "mail_not_configured" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
			expect(prisma.weeklyReportLog.createMany).not.toHaveBeenCalled();
		});
	});

	describe("RESEND_API_KEY가 있을 때", () => {
		let app: INestApplication;
		let prisma: ReturnType<typeof createPrisma>;

		beforeAll(() => {
			process.env.RESEND_API_KEY = "re_test_key";
		});

		beforeEach(async () => {
			prisma = createPrisma();
			app = await createApp(prisma);
		});

		afterEach(async () => {
			await app.close();
			vi.unstubAllGlobals();
		});

		afterAll(() => {
			delete process.env.RESEND_API_KEY;
		});

		const post = (body: object) =>
			request(app.getHttpServer()).post(PATH).set(WEBHOOK_SECRET_HEADER, TEST_ENV.WEBHOOK_SECRET).send(body);

		it("대상이 없으면 0건으로 ok를 돌려준다(빈 본문도 정기 모드)", async () => {
			const response = await post({});

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ status: "ok", sent: 0, skipped: 0, failed: 0 });
		});

		it("작성자가 있으면 Resend로 보내고 sent 기록을 남긴다", async () => {
			const fetchMock = vi.fn<(url: string, init: { body: string }) => Promise<Response>>().mockResolvedValue(new Response("{}", { status: 200 }));

			vi.stubGlobal("fetch", fetchMock);
			prisma.$queryRaw
				// 작성자 목록
				.mockResolvedValueOnce([{ user_id: USER_ID }] as never)
				// 기간 메모
				.mockResolvedValueOnce([
					{
						id: 1n,
						user_id: USER_ID,
						title: "글",
						url: "https://example.com",
						memo: "본문",
						created_at: new Date("2026-11-15T00:00:00Z"),
					},
				] as never)
				// 로그인 이메일
				.mockResolvedValueOnce([{ user_id: USER_ID, email: "user@example.com" }] as never);

			const response = await post({});

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ status: "ok", sent: 1, skipped: 0, failed: 0 });
			expect(fetchMock).toHaveBeenCalledTimes(1);
			expect(JSON.parse(fetchMock.mock.calls[0][1].body).to).toEqual(["user@example.com"]);
			expect(prisma.weeklyReportLog.createMany.mock.calls[0][0].data[0]).toMatchObject({
				userId: USER_ID,
				status: "sent",
				isTest: false,
			});
		});

		it("크론 resurface는 RESURFACE_ENABLED가 없으면 disabled로 끝난다", async () => {
			const response = await post({ kind: "resurface" });

			expect(response.status).toBe(200);
			expect(response.body).toEqual({
				status: "ok",
				disabled: true,
				sent: 0,
				holdout: 0,
				skipped: 0,
				failed: 0,
			});
		});

		it("DB 조회가 실패하면 내부 정보 없이 500을 돌려준다", async () => {
			prisma.$queryRaw.mockRejectedValue(new Error("connection refused: secret-host"));

			const response = await post({});

			expect(response.status).toBe(500);
			expect(response.body).toEqual({ status: "error", message: "internal_error" });
		});
	});
});
