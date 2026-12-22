import "reflect-metadata";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NestFactory } from "@nestjs/core";
import { buildOpenApiDocument } from "./openapi.js";

/**
 * `apps/api/openapi.json`을 만든다(`pnpm -F @web-memo/api openapi`).
 * @description 서버를 띄우지 않고 앱만 초기화한다. 필수 환경 변수 검증을 통과하는 더미 값을 채우고(실제 값은 읽지 않는다),
 * DB는 첫 쿼리 때 연결하므로 연결하지 않는다.
 */
const DUMMY_ENV = {
	WEBHOOK_SECRET: "openapi-generation-webhook-secret-0000",
	UNSUBSCRIBE_SECRET: "openapi-generation-unsubscribe-secret-00",
	SLACK_FEEDBACK_WEBHOOK_URL: "https://hooks.slack.invalid/feedback",
	SLACK_SIGNUP_WEBHOOK_URL: "https://hooks.slack.invalid/signup",
	DATABASE_URL: "postgresql://openapi:openapi@localhost:5432/postgres",
};

for (const [name, value] of Object.entries(DUMMY_ENV)) {
	process.env[name] = value;
}

// AppModule을 가져오는 순간 ConfigModule이 환경 변수를 검증하므로, 위에서 값을 채운 뒤에 가져온다(정적 import는 맨 앞에서 실행된다)
const { AppModule } = await import("../app.module.js");

const app = await NestFactory.create(AppModule, {
	logger: ["error"],
	abortOnError: false,
});

await app.init();

const output = fileURLToPath(new URL("../../openapi.json", import.meta.url));

writeFileSync(
	output,
	`${JSON.stringify(buildOpenApiDocument(app), null, "\t")}\n`,
);

await app.close();
