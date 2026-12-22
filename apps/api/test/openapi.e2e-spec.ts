import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { isOpenApiEnabled, setupOpenApi } from "../src/openapi/openapi.js";

const createApp = async (enabled: boolean) => {
	const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
	const app = moduleRef.createNestApplication();

	setupOpenApi(app, enabled);
	await app.init();

	return app;
};

describe("OpenAPI 문서", () => {
	describe("OPENAPI_ENABLED=true", () => {
		let app: INestApplication;

		beforeAll(async () => {
			app = await createApp(isOpenApiEnabled("true"));
		});

		afterAll(async () => {
			await app.close();
		});

		it("/docs-json에 모든 도메인의 경로와 보안 스키마가 있다", async () => {
			const response = await request(app.getHttpServer()).get("/docs-json");

			expect(response.status).toBe(200);

			const paths = Object.keys(response.body.paths);

			for (const path of [
				"/health",
				"/memos",
				"/memos/{id}",
				"/categories",
				"/favorites",
				"/highlights",
				"/highlight-memos",
				"/settings",
				"/notices/latest",
				"/feedbacks",
				"/notification-settings",
				"/notification-schedules",
				"/push-tokens",
				"/blog-reading/page",
				"/admin/me",
				"/admin/stats",
				"/public/memo-count",
				"/auth/kakao",
				"/webhooks/signup",
				"/jobs/weekly-memo-report",
				"/blog-catalog/ingest",
			]) {
				expect(paths).toContain(path);
			}

			expect(Object.keys(response.body.components.securitySchemes)).toEqual(
				expect.arrayContaining(["bearer", "webhook-secret", "blog-catalog-ingest-secret"]),
			);
			expect(response.body.paths["/memos"].get.security).toEqual([{ bearer: [] }]);
			expect(response.body.paths["/memos"].get.tags).toEqual(["Memos"]);
			expect(Object.keys(response.body.paths["/memos"].get.responses)).toEqual(
				expect.arrayContaining(["401", "429", "500"]),
			);
		});

		it("/docs에 UI가 열린다", async () => {
			const response = await request(app.getHttpServer()).get("/docs");

			expect(response.status).toBe(200);
			expect(response.text).toContain("swagger-ui");
		});
	});

	describe("OPENAPI_ENABLED가 없거나 true가 아니면", () => {
		let app: INestApplication;

		beforeAll(async () => {
			app = await createApp(isOpenApiEnabled(undefined));
		});

		afterAll(async () => {
			await app.close();
		});

		it.each(["/docs", "/docs-json"])("%s는 404다", async (path) => {
			expect((await request(app.getHttpServer()).get(path)).status).toBe(404);
		});

		it.each([undefined, "", "false", "TRUE", "1", "yes"])(
			"OPENAPI_ENABLED=%j는 꺼짐으로 본다",
			(value) => {
				expect(isOpenApiEnabled(value)).toBe(false);
			},
		);
	});
});
