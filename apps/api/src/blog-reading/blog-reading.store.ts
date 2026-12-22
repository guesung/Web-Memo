import { ForbiddenException, Injectable } from "@nestjs/common";
import { InvalidInputError } from "../common/db-errors.js";
import { Prisma } from "../generated/prisma/client.js";
import { readSqlMessage, readSqlState } from "../memos/sql-state.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { GetBlogReadingPageDto } from "./blog-reading.dto.js";

/** 한 페이지의 기본 글 수. 클라이언트 `BLOG_READING_PAGE_SIZE`와 같은 값이다 */
const DEFAULT_PAGE_SIZE = 30;

/** DB 함수가 일부러 던지는 입력 거절 문구(`invalid_cursor` 등). 이 모양만 응답에 싣는다 */
const REASON_PATTERN = /^invalid_[a-z_]+$/;

/**
 * 블로그 정주행(구독·체크리스트·수집 재개). DB의 `*_for_user` 함수를 부르고 결과(jsonb)를 그대로 돌려준다.
 * @description 원본 RPC(`get_blog_reading_page` 등)는 `auth.uid()`로 사용자를 정해 api_server 접속에서는 쓸 수 없다. 사용자를 인자로 받는 짝 함수가
 * 같은 원본 함수를 그 사용자로 실행한다(마이그레이션 20261222180000). 응답 모양은 원본과 같고(camelCase) 클라이언트 `blogReading.ts` 타입과 맞다.
 * 오류: 22023(`invalid_*`) → InvalidInputError(문구가 이유), 42501 + `subscription_required` → 403.
 */
@Injectable()
export class BlogReadingStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 내 구독 범위의 체크리스트 한 페이지(`get_blog_reading_page`) */
	page(userId: string, params: GetBlogReadingPageDto): Promise<unknown> {
		return this.call(Prisma.sql`
			select memo.get_blog_reading_page_for_user(
				${userId}::uuid,
				${params.blogId ?? null}::text,
				${params.sort ?? "oldest"}::text,
				${params.pageSize ?? DEFAULT_PAGE_SIZE}::integer,
				${params.cursor ? JSON.stringify(params.cursor) : null}::jsonb,
				${params.catalogVersion ?? null}::timestamptz
			) as result`);
	}

	/** 내 구독별 수집 글 수·메모 완료 수·수집 상태(`get_blog_reading_summary`) */
	summary(userId: string): Promise<unknown> {
		return this.call(Prisma.sql`
			select memo.get_blog_reading_summary_for_user(${userId}::uuid) as result`);
	}

	/** 블로그를 구독하거나 해제한다(`set_blog_subscription`). 같은 상태로 다시 불러도 시각이 바뀌지 않는다 */
	setSubscription(
		userId: string,
		blogId: string,
		active: boolean,
	): Promise<unknown> {
		return this.call(Prisma.sql`
			select memo.set_blog_subscription_for_user(${userId}::uuid, ${blogId}::text, ${active}::boolean) as result`);
	}

	/** 멈춘 수집의 재개를 요청한다(`request_blog_sync`). 구독하지 않은 블로그면 403 */
	requestSync(userId: string, blogId: string): Promise<unknown> {
		return this.call(Prisma.sql`
			select memo.request_blog_sync_for_user(${userId}::uuid, ${blogId}::text) as result`);
	}

	private async call(query: Prisma.Sql): Promise<unknown> {
		try {
			const rows = await this.prisma.$queryRaw<{ result: unknown }[]>(query);

			return rows[0].result;
		} catch (error) {
			const sqlState = readSqlState(error);
			const message = readSqlMessage(error);

			if (sqlState === "22023" && message && REASON_PATTERN.test(message)) {
				throw new InvalidInputError(message);
			}

			// 42501은 DB 권한 부족도 같은 코드라 함수가 던진 문구까지 맞을 때만 "구독 필요"로 본다(권한 설정 실수를 가리지 않는다)
			if (sqlState === "42501" && message === "subscription_required") {
				throw new ForbiddenException({ error: "subscription_required" });
			}

			throw error;
		}
	}
}
