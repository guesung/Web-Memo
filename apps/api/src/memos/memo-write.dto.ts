import { Type } from "class-transformer";
import {
	ArrayMaxSize,
	IsArray,
	IsBoolean,
	IsDateString,
	IsInt,
	IsNotEmpty,
	IsNumber,
	IsOptional,
	IsString,
	Max,
	Min,
	ValidateNested,
} from "class-validator";

/** id·category_id의 상한. JS 숫자로 정확히 다룰 수 있는 정수 범위 */
const MAX_ID = Number.MAX_SAFE_INTEGER;

/** 한 번에 보낼 수 있는 id·행 개수. 선택한 메모 일괄 작업의 현실적인 상한이다 */
export const MAX_BATCH_SIZE = 500;

/**
 * 클라이언트가 보낼 수 있는 메모 필드(`MemoTable["Insert"]` 중 서버가 맡지 않는 것).
 * @description 빠진 것: `user_id`(토큰의 사용자로 덮는다), `page_key`(서버가 url에서 계산한다),
 * `is_public`·`shared_at`·`like_count`·`bookmark_count`·`comment_count`(공유 기능이 DB 트리거로 관리하며 이 경로로는 보내지 않는다).
 * ValidationPipe의 whitelist가 여기 없는 필드를 조용히 떨어뜨린다.
 */
class MemoFieldsDto {
	@IsOptional()
	@IsString()
	favIconUrl?: string | null;

	@IsOptional()
	@IsString()
	impression?: string | null;

	@IsOptional()
	@IsString()
	actionItem?: string | null;

	@IsOptional()
	@IsBoolean()
	isWish?: boolean | null;

	@IsOptional()
	@IsBoolean()
	isStar?: boolean | null;

	@IsOptional()
	@IsBoolean()
	isReading?: boolean | null;

	@IsOptional()
	@IsDateString()
	plannedDate?: string | null;

	@IsOptional()
	@IsInt()
	@Min(1)
	@Max(MAX_ID)
	category_id?: number | null;

	@IsOptional()
	@IsDateString()
	created_at?: string | null;

	@IsOptional()
	@IsDateString()
	updated_at?: string | null;
}

/** `insertMemo`: 새 메모. 필수는 title·url·memo */
export class CreateMemoDto extends MemoFieldsDto {
	@IsString()
	title!: string;

	@IsString()
	@IsNotEmpty()
	url!: string;

	@IsString()
	memo!: string;
}

/** `updateMemo`: 바꿀 필드만. `url`을 바꿔도 page_key는 서버가 건드리지 않는다(DB 트리거가 비운다) */
export class UpdateMemoDto extends MemoFieldsDto {
	@IsOptional()
	@IsString()
	title?: string;

	@IsOptional()
	@IsString()
	@IsNotEmpty()
	url?: string;

	@IsOptional()
	@IsString()
	memo?: string;

	/** 바꿀 때만 쓰는 page_key. 클라이언트가 url을 바꾸면서 새 키를 함께 보낸다 */
	@IsOptional()
	@IsString()
	page_key?: string;
}

/** upsert 행에 붙어 오는 카테고리 조인 결과. id만 쓴다(`category_id`로 바꿔 저장) */
class UpsertCategoryDto {
	@IsInt()
	@Min(1)
	@Max(MAX_ID)
	id!: number;
}

/** `upsertMemos`의 한 행: 조회한 메모를 그대로 되돌려 보내는 쓰임(삭제 취소)이라 id·deleted_at이 허용된다 */
export class UpsertMemoDto extends UpdateMemoDto {
	@IsOptional()
	@IsInt()
	@Min(1)
	@Max(MAX_ID)
	id?: number;

	@IsOptional()
	@IsDateString()
	deleted_at?: string | null;

	@IsOptional()
	@ValidateNested()
	@Type(() => UpsertCategoryDto)
	category?: UpsertCategoryDto | null;
}

/** 여러 메모를 가리키는 id 목록. 빈 목록은 아무것도 하지 않는다 */
export class MemoIdsDto {
	@IsArray()
	@ArrayMaxSize(MAX_BATCH_SIZE)
	@IsNumber({ allowNaN: false, allowInfinity: false }, { each: true })
	@IsInt({ each: true })
	@Min(1, { each: true })
	@Max(MAX_ID, { each: true })
	ids!: number[];
}
