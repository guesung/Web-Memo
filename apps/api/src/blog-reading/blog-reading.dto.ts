import {
	IsBoolean,
	IsInt,
	IsISO8601,
	IsObject,
	IsOptional,
	IsString,
	MaxLength,
} from "class-validator";

/** 블로그 id의 상한. 값의 유효성(지원하는 블로그인가)은 DB 함수가 판정한다 */
export const MAX_BLOG_ID_LENGTH = 64;

/**
 * `get_blog_reading_page`의 인자. 모두 선택이고 빠진 값은 DB 함수의 기본값(전체 구독·`oldest`·30개·첫 페이지)이다.
 * @description 값 범위(정렬 이름·1~100·커서 모양)는 DB 함수가 판정해 `invalid_blog_id`·`invalid_sort`·`invalid_page_size`·`invalid_cursor`로 거절한다.
 * 여기서는 타입만 확인한다 — 커서는 이전 응답의 `nextCursor`를 그대로 보내므로 안쪽 모양을 DTO가 따로 알지 않는다.
 */
export class GetBlogReadingPageDto {
	@IsOptional()
	@IsString()
	@MaxLength(MAX_BLOG_ID_LENGTH)
	blogId?: string | null;

	@IsOptional()
	@IsString()
	@MaxLength(16)
	sort?: string;

	@IsOptional()
	@IsInt()
	pageSize?: number;

	@IsOptional()
	@IsObject()
	cursor?: Record<string, unknown> | null;

	/** 이전 응답의 `catalogVersion`(ISO 시각) */
	@IsOptional()
	@IsISO8601()
	catalogVersion?: string | null;
}

/** `set_blog_subscription`의 본문: 구독(`true`)·해제(`false`) */
export class SetBlogSubscriptionDto {
	@IsBoolean()
	active!: boolean;
}

/** `request_blog_sync`의 본문: 수집 재개를 요청할 블로그 */
export class RequestBlogSyncDto {
	@IsString()
	@MaxLength(MAX_BLOG_ID_LENGTH)
	blogId!: string;
}
