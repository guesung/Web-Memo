import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import {
	BEARER_SCHEME,
	BLOG_CATALOG_INGEST_SCHEME,
	WEBHOOK_SECRET_SCHEME,
} from "./api-docs.js";

/** UI는 `/docs`, JSON 문서는 `/docs-json`에 열린다 */
export const OPENAPI_UI_PATH = "docs";
export const OPENAPI_JSON_PATH = "docs-json";

/** 정확히 "true"일 때만 문서를 연다. 스테이징과 운영이 같은 서버라 기본은 비공개다 */
export const isOpenApiEnabled = (value: string | undefined) => value === "true";

/** 모든 컨트롤러의 라우트 메타데이터로 OpenAPI 문서를 만든다. 서버 앱이 `init`된 뒤 부른다 */
export const buildOpenApiDocument = (app: INestApplication) =>
	SwaggerModule.createDocument(
		app,
		new DocumentBuilder()
			.setTitle("Web Memo API")
			.setDescription(
				"Web Memo의 NestJS API. 로그인 사용자는 `Authorization: Bearer <Supabase access_token>`, 웹훅·크론은 `x-webhook-secret`으로 호출한다.",
			)
			.setVersion("1.0")
			.addBearerAuth(
				{ type: "http", scheme: "bearer", bearerFormat: "JWT" },
				BEARER_SCHEME,
			)
			.addApiKey(
				{ type: "apiKey", in: "header", name: "x-webhook-secret" },
				WEBHOOK_SECRET_SCHEME,
			)
			.addApiKey(
				{
					type: "apiKey",
					in: "header",
					name: "x-blog-catalog-ingest-secret",
				},
				BLOG_CATALOG_INGEST_SCHEME,
			)
			.build(),
	);

/** 켜져 있을 때만 `/docs`(UI)와 `/docs-json`을 연다. 꺼져 있으면 아무것도 등록하지 않아 404다 */
export const setupOpenApi = (app: INestApplication, enabled: boolean) => {
	if (!enabled) {
		return;
	}

	SwaggerModule.setup(OPENAPI_UI_PATH, app, buildOpenApiDocument(app), {
		jsonDocumentUrl: OPENAPI_JSON_PATH,
	});
};
