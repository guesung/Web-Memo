import {
	BadRequestException,
	Body,
	Controller,
	Get,
	HttpCode,
	HttpStatus,
	Logger,
	Param,
	Post,
	Put,
	UseFilters,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { type DbErrorCodes, runDb } from "../common/db-errors.js";
import { InvalidBodyFilter } from "../memos/invalid-body.filter.js";
import { ApiUserController } from "../openapi/api-docs.js";
import {
	GetBlogReadingPageDto,
	MAX_BLOG_ID_LENGTH,
	RequestBlogSyncDto,
	SetBlogSubscriptionDto,
} from "./blog-reading.dto.js";
import { BlogReadingStore } from "./blog-reading.store.js";

const ERROR_CODES: DbErrorCodes = { invalid: "invalid_request" };

/** 경로의 블로그 id. 비었거나 너무 길면 400 `{ error: "invalid_request", message: "invalid_blog_id" }` */
const readBlogId = (blogId: string): string => {
	if (blogId === "" || blogId.length > MAX_BLOG_ID_LENGTH) {
		throw new BadRequestException({
			error: "invalid_request",
			message: "invalid_blog_id",
		});
	}

	return blogId;
};

/**
 * 블로그 정주행(구독·체크리스트·수집 재개). 로그인 사용자만 부르고 대상은 항상 토큰의 사용자다.
 * @description 클라이언트 `blogReadingService`의 RPC 4개와 1:1이다. 응답은 `{ data }`이고 `data`는 원본 RPC가 돌려주던 jsonb와 같은 모양(camelCase)이다.
 * 실패: 잘못된 입력 400 `{ error: "invalid_request", message: "invalid_blog_id" | "invalid_sort" | "invalid_page_size" | "invalid_cursor" }`
 * (본문 타입 오류는 `invalid_body`), 구독하지 않은 블로그의 수집 요청 403 `{ error: "subscription_required" }`, 그 밖의 실패는 500 `{ error: "internal_error" }`.
 * 클라이언트의 `unauthenticated`(원본 PT401/42501)는 401, `invalid_request`는 400, `subscription_required`는 403으로 옮긴다.
 */
@ApiUserController("BlogReading")
@Controller("blog-reading")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class BlogReadingController {
	private readonly logger = new Logger(BlogReadingController.name);

	constructor(private readonly blogReadingStore: BlogReadingStore) {}

	/**
	 * `get_blog_reading_page`: 본문 `{ blogId?, sort?, pageSize?, cursor?, catalogVersion? }` → 200 `{ data: { items, nextCursor, catalogVersion, newArticleCount, sources } }`.
	 * @description 커서가 객체라 읽기인데도 POST다(`/highlight-memos/by-*`와 같은 이유).
	 */
	@Post("page")
	@HttpCode(HttpStatus.OK)
	async page(
		@CurrentUser() user: AuthUser,
		@Body() body: GetBlogReadingPageDto,
	) {
		return runDb(this.logger, "블로그 정주행 목록", ERROR_CODES, async () => ({
			data: await this.blogReadingStore.page(user.id, body),
		}));
	}

	/** `get_blog_reading_summary`: `{ data: { sources, nextCheckAt } }` */
	@Get("summary")
	async summary(@CurrentUser() user: AuthUser) {
		return runDb(this.logger, "블로그 정주행 요약", ERROR_CODES, async () => ({
			data: await this.blogReadingStore.summary(user.id),
		}));
	}

	/** `set_blog_subscription`: 본문 `{ active: boolean }` → `{ data: { blogId, active, subscribedAt, unsubscribedAt } }` (멱등) */
	@Put("subscriptions/:blogId")
	async setSubscription(
		@CurrentUser() user: AuthUser,
		@Param("blogId") rawBlogId: string,
		@Body() body: SetBlogSubscriptionDto,
	) {
		const blogId = readBlogId(rawBlogId);

		return runDb(this.logger, "블로그 구독 변경", ERROR_CODES, async () => ({
			data: await this.blogReadingStore.setSubscription(
				user.id,
				blogId,
				body.active,
			),
		}));
	}

	/**
	 * `request_blog_sync`: 본문 `{ blogId }` → 200 `{ data: { blogId, status: "queued" | "running" | "throttled", coalesced, requestedAt, nextCheckAt, nextRequestAt? } }`.
	 * @description 접수·실행 중·15분 제한은 모두 200이고 `status`로 구분한다.
	 */
	@Post("sync-requests")
	@HttpCode(HttpStatus.OK)
	async requestSync(
		@CurrentUser() user: AuthUser,
		@Body() body: RequestBlogSyncDto,
	) {
		return runDb(this.logger, "블로그 수집 재개", ERROR_CODES, async () => ({
			data: await this.blogReadingStore.requestSync(user.id, body.blogId),
		}));
	}
}
