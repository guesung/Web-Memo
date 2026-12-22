import { createHash, timingSafeEqual } from "node:crypto";
import {
	type CanActivate,
	type ExecutionContext,
	HttpException,
	HttpStatus,
	Injectable,
	Logger,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Request } from "express";
import type { Env } from "../config/env.validation.js";

export const INGEST_SECRET_HEADER = "x-blog-catalog-ingest-secret";
const MIN_SECRET_LENGTH = 32;

/**
 * 수집 secret 비교.
 * @description 두 값을 SHA-256으로 같은 길이로 만든 뒤 전 구간을 비교해, 길이나 앞부분 일치 여부가 응답 시간으로 새지 않게 한다.
 * 값을 로그에 남기지 않는다.
 */
export const isSecretMatch = (
	providedSecret: string | undefined,
	expectedSecret: string,
) => {
	const digest = (value: string) => createHash("sha256").update(value).digest();

	return (
		providedSecret !== undefined &&
		timingSafeEqual(digest(providedSecret), digest(expectedSecret))
	);
};

/**
 * 블로그 카탈로그 수집기(GitHub Actions)만 부르는 엔드포인트의 호출자를 수집 전용 secret으로 확인한다.
 * @description 공용 WEBHOOK_SECRET과 나눈 이유: 쓰기 권한이 카탈로그에 한정된 값을 GitHub에만 두기 위해서다.
 * 실패 본문은 수집기(ingestClient)가 읽는 `{ message, code }` 형태다.
 */
@Injectable()
export class IngestSecretGuard implements CanActivate {
	private readonly logger = new Logger(IngestSecretGuard.name);

	constructor(private readonly config: ConfigService<Env, true>) {}

	canActivate(context: ExecutionContext) {
		const expected = this.config.get("BLOG_CATALOG_INGEST_SECRET", {
			infer: true,
		});

		if (!expected || expected.length < MIN_SECRET_LENGTH) {
			this.logger.error(
				"BLOG_CATALOG_INGEST_SECRET이 없거나 너무 짧습니다. GitHub Secret으로 32자 이상 값을 등록하고 API를 배포하세요",
			);

			throw new HttpException(
				{
					message: "수집 엔드포인트가 설정되지 않았습니다",
					code: "not_configured",
				},
				HttpStatus.SERVICE_UNAVAILABLE,
			);
		}

		const request = context.switchToHttp().getRequest<Request>();

		if (!isSecretMatch(request.header(INGEST_SECRET_HEADER), expected)) {
			throw new HttpException(
				{ message: "인증에 실패했습니다", code: "unauthorized" },
				HttpStatus.UNAUTHORIZED,
			);
		}

		return true;
	}
}
