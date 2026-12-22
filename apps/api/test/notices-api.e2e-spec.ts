import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import type { Sql } from "../src/generated/prisma/internal/prismaNamespace.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const NOTICE = { id: 1, title_ko: "공지", title_en: "Notice", link_target: "open_options" };

describe("공지 API", () => {
	let app: INestApplication;
	const prisma = { $queryRaw: vi.fn(async (_sql: Sql) => [{ row: NOTICE }]) };
	const gotrue = vi.fn();

	beforeAll(async () => {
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
	});

	beforeEach(() => {
		prisma.$queryRaw.mockClear();
	});

	it("GET /notices/latest: 로그인 없이 { data: 공지 }를 돌려주고 인증 서버를 부르지 않는다", async () => {
		const response = await request(app.getHttpServer()).get("/notices/latest");

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ data: NOTICE });
		expect(gotrue).not.toHaveBeenCalled();
	});

	it("노출 중인 공지가 없으면 { data: null }", async () => {
		prisma.$queryRaw.mockResolvedValueOnce([]);

		const response = await request(app.getHttpServer()).get("/notices/latest");

		expect(response.status).toBe(200);
		expect(response.body).toEqual({ data: null });
	});

	it("DB 오류는 500이고 내부 정보를 싣지 않는다", async () => {
		prisma.$queryRaw.mockRejectedValueOnce(new Error("connection refused: secret-host"));

		const response = await request(app.getHttpServer()).get("/notices/latest");

		expect(response.status).toBe(500);
		expect(response.body).toEqual({ error: "internal_error" });
	});
});
