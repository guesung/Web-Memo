import {
	BadRequestException,
	Body,
	Controller,
	HttpCode,
	HttpException,
	HttpStatus,
	InternalServerErrorException,
	Post,
	UseGuards,
} from "@nestjs/common";
import { ApiSecurity, ApiTags } from "@nestjs/swagger";
import { BLOG_CATALOG_INGEST_SCHEME } from "../openapi/api-docs.js";
import {
	BlogCatalogService,
	IngestRejectedError,
} from "./blog-catalog.service.js";
import { IngestSecretGuard } from "./ingest-secret.guard.js";
import { parseIngestRequest } from "./validate.js";

/**
 * 블로그 정주행 카탈로그 수집 엔드포인트. 호출자는 GitHub Actions의 Node 수집기 하나다.
 * @description 인증은 수집 전용 secret 헤더(IngestSecretGuard)다. 요청·응답은 Edge Function blog-catalog-ingest와 같다:
 * 성공 200 + DB 함수 결과(JSON). 실패는 `{ message, code }` 형태로
 * 400(요청 형식) · 401(secret) · 409(stale lease/세대) · 413(본문 1MB 초과) · 422(DB 검증 거절) · 500 · 503(secret 미설정).
 */
@ApiTags("BlogCatalog")
@ApiSecurity(BLOG_CATALOG_INGEST_SCHEME)
@Controller("blog-catalog/ingest")
@UseGuards(IngestSecretGuard)
export class BlogCatalogController {
	constructor(private readonly blogCatalogService: BlogCatalogService) {}

	@Post()
	@HttpCode(HttpStatus.OK)
	async ingest(@Body() body: unknown) {
		const parsed = parseIngestRequest(body);

		if (!parsed.ok) {
			throw new BadRequestException({
				message: parsed.message,
				code: "invalid_request",
			});
		}

		try {
			return await this.blogCatalogService.ingest(parsed.value);
		} catch (error) {
			if (error instanceof IngestRejectedError) {
				throw new HttpException(
					{ message: error.message, code: error.code },
					error.status,
				);
			}

			throw new InternalServerErrorException({
				message: "저장에 실패했습니다",
				code: "internal_error",
			});
		}
	}
}
