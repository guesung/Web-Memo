import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { WEBHOOK_SECRET_HEADER } from "../src/webhook/webhook-secret.guard.js";
import { TEST_ENV } from "./testEnv.js";

const PATH = "/jobs/daily-article-reminder";

describe("POST /jobs/daily-article-reminder", () => {
	let app: INestApplication;
	const prisma = {
		notificationSchedule: { findMany: vi.fn() },
		notificationSetting: { findMany: vi.fn() },
		notificationLog: { findMany: vi.fn(), createMany: vi.fn() },
	};

	beforeAll(async () => {
		// 실제 DB에 붙지 않게 PrismaService만 가짜로 바꾼다. 가드·컨트롤러·서비스는 진짜다
		const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
			.overrideProvider(PrismaService)
			.useValue(prisma)
			.compile();

		app = moduleRef.createNestApplication();
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(() => {
		prisma.notificationSchedule.findMany.mockReset().mockResolvedValue([]);
		prisma.notificationSetting.findMany.mockReset().mockResolvedValue([]);
		prisma.notificationLog.findMany.mockReset().mockResolvedValue([]);
	});

	it("비밀 헤더가 없거나 틀리면 401이고 DB를 읽지 않는다", async () => {
		const missing = await request(app.getHttpServer()).post(PATH).send({});
		const wrong = await request(app.getHttpServer())
			.post(PATH)
			.set(WEBHOOK_SECRET_HEADER, "wrong")
			.send({});

		expect(missing.status).toBe(401);
		expect(wrong.status).toBe(401);
		expect(prisma.notificationSchedule.findMany).not.toHaveBeenCalled();
	});

	it("알림 대상이 없으면 0건으로 success를 돌려준다(pg_cron의 빈 본문)", async () => {
		const response = await request(app.getHttpServer())
			.post(PATH)
			.set(WEBHOOK_SECRET_HEADER, TEST_ENV.WEBHOOK_SECRET)
			.send({});

		expect(response.status).toBe(200);
		expect(response.body).toEqual({
			status: "success",
			notified: 0,
			skipped: 0,
			failed: 0,
		});
	});

	it("DB 조회가 실패하면 내부 정보 없이 500을 돌려준다", async () => {
		prisma.notificationSchedule.findMany.mockRejectedValue(
			new Error("connection refused: secret-host"),
		);

		const response = await request(app.getHttpServer())
			.post(PATH)
			.set(WEBHOOK_SECRET_HEADER, TEST_ENV.WEBHOOK_SECRET)
			.send({});

		expect(response.status).toBe(500);
		expect(response.body).toEqual({ status: "error", message: "internal_error" });
	});
});
