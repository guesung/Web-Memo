import {
	ArrayMaxSize,
	IsArray,
	IsIn,
	IsInt,
	IsNotEmpty,
	IsOptional,
	IsString,
	Max,
	MaxLength,
	Min,
} from "class-validator";

/** DB 체크 제약(`highlight_color_check`)과 같은 색 목록 */
export const HIGHLIGHT_COLORS = [
	"yellow",
	"green",
	"blue",
	"pink",
	"purple",
] as const;

const MAX_URL_LENGTH = 4000;
/** 인용문·앞뒤 문맥·메모의 상한. 선택한 문장 길이이므로 이보다 길면 잘못된 입력이다 */
const MAX_TEXT_LENGTH = 20000;
const MAX_INT = 2_147_483_647;

/** 한 번에 조회하는 주소·페이지 키 수. 메모 목록 한 화면이 가리키는 페이지 수보다 넉넉하다 */
export const MAX_URL_BATCH_SIZE = 500;

/**
 * `insertHighlight`: 새 하이라이트. 필수는 url·exact_text.
 * @description `user_id`는 토큰의 사용자로 덮고 `page_key`는 url에서 서버가 계산한다. `created_at`·`updated_at`·`id`는 DB가 정한다.
 * ValidationPipe의 whitelist가 여기 없는 필드를 조용히 떨어뜨린다.
 */
export class CreateHighlightDto {
	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_URL_LENGTH)
	url!: string;

	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_TEXT_LENGTH)
	exact_text!: string;

	@IsOptional()
	@IsString()
	@MaxLength(MAX_TEXT_LENGTH)
	title?: string | null;

	@IsOptional()
	@IsString()
	@MaxLength(MAX_URL_LENGTH)
	favIconUrl?: string | null;

	@IsOptional()
	@IsString()
	@MaxLength(MAX_TEXT_LENGTH)
	prefix_text?: string | null;

	@IsOptional()
	@IsString()
	@MaxLength(MAX_TEXT_LENGTH)
	suffix_text?: string | null;

	@IsOptional()
	@IsInt()
	@Min(0)
	@Max(MAX_INT)
	text_position_start?: number | null;

	@IsOptional()
	@IsIn(HIGHLIGHT_COLORS)
	color?: (typeof HIGHLIGHT_COLORS)[number];

	@IsOptional()
	@IsString()
	@MaxLength(MAX_TEXT_LENGTH)
	note?: string | null;
}

/**
 * `updateHighlight`: 바꿀 필드만(색·메모). `scopeUrl`을 주면 그 url의 하이라이트일 때만 바꾼다(원본 `scope.url`).
 * @description 소유자 범위(`scope.userId`)는 항상 토큰의 사용자라 받지 않는다.
 */
export class UpdateHighlightDto {
	@IsOptional()
	@IsIn(HIGHLIGHT_COLORS)
	color?: (typeof HIGHLIGHT_COLORS)[number];

	@IsOptional()
	@IsString()
	@MaxLength(MAX_TEXT_LENGTH)
	note?: string | null;

	@IsOptional()
	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_URL_LENGTH)
	scopeUrl?: string;
}

/** `getHighlightsByUrls`·`getHighlightCounts`의 주소 목록 */
export class UrlsDto {
	@IsArray()
	@ArrayMaxSize(MAX_URL_BATCH_SIZE)
	@IsString({ each: true })
	@MaxLength(MAX_URL_LENGTH, { each: true })
	urls!: string[];
}

/** `getHighlightCountsByPageKeys`의 페이지 키 목록 */
export class PageKeysDto {
	@IsArray()
	@ArrayMaxSize(MAX_URL_BATCH_SIZE)
	@IsString({ each: true })
	@MaxLength(MAX_URL_LENGTH, { each: true })
	pageKeys!: string[];
}

/** 일괄 조회할 id 목록(연결 조회) */
export class IdsDto {
	@IsArray()
	@ArrayMaxSize(MAX_URL_BATCH_SIZE)
	@IsInt({ each: true })
	@Min(1, { each: true })
	@Max(Number.MAX_SAFE_INTEGER, { each: true })
	ids!: number[];
}
