import type { INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { configureBodyParser } from "../src/http/body-parser.js";
import { INGEST_SECRET_HEADER } from "../src/blog-catalog/ingest-secret.guard.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PATH = "/blog-catalog/ingest";
const SECRET = "i".repeat(40);
const LEASE_TOKEN = "3f2b1c9e-8a4d-4c1e-9b7a-0d5e6f7a8b9c";
const CLAIM = { action: "claim", blogId: "toss", trigger: "daily" };

const prismaError = (code: string, message: string) =>
	Object.assign(new Error(`Raw query failed. Code: ${code}`), {
		code: "P2010",
		meta: { driverAdapterError: { cause: { kind: "postgres", code, message } } },
	});

const createApp = async (prisma: { $queryRaw: ReturnType<typeof vi.fn> }) => {
	const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
		.overrideProvider(PrismaService)
		.useValue(prisma)
		.compile();
	const app = moduleRef.createNestApplication<NestExpressApplication>();

	configureBodyParser(app);
	await app.init();

	return app;
};

describe("POST /blog-catalog/ingest", () => {
	describe("BLOG_CATALOG_INGEST_SECRET이 없을 때", () => {
		let app: INestApplication;
		const prisma = { $queryRaw: vi.fn() };

		beforeAll(async () => {
			delete process.env.BLOG_CATALOG_INGEST_SECRET;
			app = await createApp(prisma);
		});

		afterAll(async () => {
			await app.close();
		});

		it("누가 불러도 503(not_configured)이고 DB를 부르지 않는다", async () => {
			const response = await request(app.getHttpServer())
				.post(PATH)
				.set(INGEST_SECRET_HEADER, SECRET)
				.send(CLAIM);

			expect(response.status).toBe(503);
			expect(response.body).toMatchObject({ code: "not_configured" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});
	});

	describe("BLOG_CATALOG_INGEST_SECRET이 있을 때", () => {
		let app: INestApplication;
		let prisma: { $queryRaw: ReturnType<typeof vi.fn> };

		beforeAll(() => {
			process.env.BLOG_CATALOG_INGEST_SECRET = SECRET;
		});

		beforeEach(async () => {
			prisma = { $queryRaw: vi.fn(async () => [{ result: { claimed: true, generation: 4 } }]) };
			app = await createApp(prisma);
		});

		afterEach(async () => {
			await app.close();
		});

		afterAll(() => {
			delete process.env.BLOG_CATALOG_INGEST_SECRET;
		});

		const post = (body: object | string, secret: string | null = SECRET) => {
			const req = request(app.getHttpServer()).post(PATH).type("json");

			return secret === null ? req.send(body) : req.set(INGEST_SECRET_HEADER, secret).send(body);
		};

		it("secret이 없거나 틀리면 401이고 DB를 부르지 않는다", async () => {
			const missing = await post(CLAIM, null);
			const wrong = await post(CLAIM, "x".repeat(40));

			expect(missing.status).toBe(401);
			expect(missing.body).toMatchObject({ code: "unauthorized" });
			expect(wrong.status).toBe(401);
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("깨진 JSON은 400, 스키마 위반도 400(invalid_request)이고 DB를 부르지 않는다", async () => {
			const malformed = await post("{not json");
			const invalid = await post({ action: "claim", blogId: "velog", trigger: "daily" });

			expect(malformed.status).toBe(400);
			expect(invalid.status).toBe(400);
			expect(invalid.body).toMatchObject({ code: "invalid_request" });
			expect(prisma.$queryRaw).not.toHaveBeenCalled();
		});

		it("claim은 DB 함수 결과를 그대로 200으로 돌려준다", async () => {
			const response = await post(CLAIM);

			expect(response.status).toBe(200);
			expect(response.body).toEqual({ claimed: true, generation: 4 });
			expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
		});

		it("stale lease는 409(stale_lease)다", async () => {
			prisma.$queryRaw.mockRejectedValue(prismaError("PT409", "stale_lease"));

			const response = await post({
				action: "checkpoint",
				blogId: "toss",
				generation: 1,
				leaseToken: LEASE_TOKEN,
				checkpoint: { nextPage: 2 },
			});

			expect(response.status).toBe(409);
			expect(response.body).toEqual({ message: "stale_lease", code: "stale_lease" });
		});

		it("DB 검증 거절(22xxx)은 422(rejected)와 사유다", async () => {
			prisma.$queryRaw.mockRejectedValue(prismaError("22023", "count_mismatch"));

			const response = await post({
				action: "finish",
				blogId: "toss",
				generation: 1,
				leaseToken: LEASE_TOKEN,
				evidence: { kind: "toss", nextIsNull: true, reportedCount: 5, uniqueCount: 5, pageCount: 1 },
			});

			expect(response.status).toBe(422);
			expect(response.body).toEqual({ message: "count_mismatch", code: "rejected" });
		});

		it("알 수 없는 DB 오류는 내부 정보 없이 500이다", async () => {
			prisma.$queryRaw.mockRejectedValue(prismaError("XX000", "relation memo.secret_table exploded"));

			const response = await post({
				action: "fail",
				blogId: "toss",
				generation: 1,
				leaseToken: LEASE_TOKEN,
				errorCode: "network",
			});

			expect(response.status).toBe(500);
			expect(response.body).toEqual({ message: "저장에 실패했습니다", code: "internal_error" });
			expect(JSON.stringify(response.body)).not.toContain("secret_table");
		});

		it("기본 한도(100kb)를 넘는 배치도 받고, 1MB를 넘으면 413이다", async () => {
			const items = Array.from({ length: 100 }, (_, index) => ({
				providerId: String(index),
				title: "t".repeat(400),
				url: `https://toss.tech/article/${"a".repeat(1500)}-${index}`,
				aliasUrls: [],
			}));
			const batch = { action: "batch", blogId: "toss", generation: 1, leaseToken: LEASE_TOKEN, items };

			expect(JSON.stringify(batch).length).toBeGreaterThan(100 * 1024);
			expect((await post(batch)).status).toBe(200);

			const tooLarge = await post({ ...batch, padding: "p".repeat(1024 * 1024) });

			expect(tooLarge.status).toBe(413);
		});
	});
});
