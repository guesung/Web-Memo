import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import type { IngestRequest } from "./validate.js";

/**
 * 블로그 카탈로그 쓰기. memo 스키마의 수집 함수(claim·batch·checkpoint·finish·fail)를 그대로 부른다.
 * @description 검증·lease 확인·원자적 저장은 DB 함수(security definer) 안에서 한 문장으로 끝난다.
 * 함수가 던지는 stale_lease(PT409)·검증 거절(22xxx)은 Prisma 오류로 올라온다.
 */
@Injectable()
export class BlogCatalogStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 검증된 요청을 같은 이름의 DB 함수 호출로 옮기고 그 jsonb 결과를 돌려준다 */
	async run(request: IngestRequest): Promise<unknown> {
		const rows = await this.query(request);

		return rows.at(0)?.result ?? {};
	}

	private query(request: IngestRequest) {
		switch (request.action) {
			case "claim":
				return this.prisma.$queryRaw<{ result: unknown }[]>`
					select memo.claim_blog_sync(
						${request.blogId}::text,
						${request.trigger}::text,
						${request.force}::boolean,
						${request.leaseSeconds}::integer
					) as result`;
			case "batch":
				return this.prisma.$queryRaw<{ result: unknown }[]>`
					select memo.ingest_blog_batch(
						${request.blogId}::text,
						${request.generation}::bigint,
						${request.leaseToken}::uuid,
						${JSON.stringify(request.items)}::jsonb
					) as result`;
			case "checkpoint":
				return this.prisma.$queryRaw<{ result: unknown }[]>`
					select memo.save_blog_checkpoint(
						${request.blogId}::text,
						${request.generation}::bigint,
						${request.leaseToken}::uuid,
						${JSON.stringify(request.checkpoint)}::jsonb
					) as result`;
			case "finish":
				return this.prisma.$queryRaw<{ result: unknown }[]>`
					select memo.finish_blog_sync(
						${request.blogId}::text,
						${request.generation}::bigint,
						${request.leaseToken}::uuid,
						${JSON.stringify(request.evidence)}::jsonb
					) as result`;
			case "fail":
				return this.prisma.$queryRaw<{ result: unknown }[]>`
					select memo.fail_blog_sync(
						${request.blogId}::text,
						${request.generation}::bigint,
						${request.leaseToken}::uuid,
						${request.errorCode}::text,
						${request.checkpoint === null ? null : JSON.stringify(request.checkpoint)}::jsonb,
						${request.keepCheckpoint}::boolean
					) as result`;
		}
	}
}
