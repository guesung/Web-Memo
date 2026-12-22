import { Injectable, Logger } from "@nestjs/common";
import { BlogCatalogStore } from "./blog-catalog.store.js";
import { readPostgresError } from "./sql-error.js";
import type { IngestRequest } from "./validate.js";

/** DB가 요청을 거절했다. 수집기가 상태 코드로 재시도·중단을 가르므로 코드와 문구를 그대로 전한다 */
export class IngestRejectedError extends Error {
	constructor(
		readonly status: 409 | 422,
		readonly code: "stale_lease" | "rejected",
		message: string,
	) {
		super(message);
	}
}

/** 블로그 카탈로그 수집 쓰기. DB의 거절(409·422)과 그 밖의 실패(그대로 던져 500)를 구분한다 */
@Injectable()
export class BlogCatalogService {
	private readonly logger = new Logger(BlogCatalogService.name);

	constructor(private readonly store: BlogCatalogStore) {}

	async ingest(request: IngestRequest) {
		try {
			return await this.store.run(request);
		} catch (error) {
			const postgresError = readPostgresError(error);

			// DB 함수가 던지는 메시지는 stale_lease · count_mismatch 같은 고정 코드라 그대로 돌려줘도 안전하다
			if (postgresError?.code === "PT409") {
				throw new IngestRejectedError(
					409,
					"stale_lease",
					postgresError.message,
				);
			}

			if (postgresError?.code.startsWith("22")) {
				throw new IngestRejectedError(422, "rejected", postgresError.message);
			}

			this.logger.error(
				`blog-catalog ${request.action} ${request.blogId} 실패 — ${postgresError ? `code ${postgresError.code}, ${postgresError.message}` : error instanceof Error ? error.message : error}`,
			);

			throw error;
		}
	}
}
