import type { NestExpressApplication } from "@nestjs/platform-express";

/**
 * JSON 본문 한도. Express 기본(100kb)은 블로그 수집 배치(글 100개)와 Edge Function 원본의 한도(1MB)보다 작다.
 * 한도를 넘으면 body-parser가 413으로 답한다
 */
export const JSON_BODY_LIMIT = "1mb";

/** 이 앱의 JSON 본문 파서를 등록한다. main.ts와 테스트가 같은 설정을 쓰도록 한 곳에 둔다 */
export const configureBodyParser = (app: NestExpressApplication) => {
	app.useBodyParser("json", { limit: JSON_BODY_LIMIT });
};
