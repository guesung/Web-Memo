import {
	IsInt,
	IsNotEmpty,
	IsOptional,
	IsString,
	Max,
	MaxLength,
	Min,
} from "class-validator";

/** 이름·색의 상한. 화면 입력은 훨씬 짧지만 DB는 text라 그대로 두면 끝이 없다 */
const MAX_NAME_LENGTH = 100;
const MAX_COLOR_LENGTH = 50;

/** id의 상한. JS 숫자로 정확히 다룰 수 있는 정수 범위 */
const MAX_ID = Number.MAX_SAFE_INTEGER;

/** 한 번에 저장할 수 있는 카테고리 수. 사용자당 카테고리는 많아야 수십 개다 */
export const MAX_CATEGORY_BATCH_SIZE = 100;

/**
 * `insertCategory`: 새 카테고리. 필수는 name.
 * @description `user_id`는 토큰의 사용자로 덮고, `memo_count`는 메모 트리거가 관리하며 `created_at`·`id`는 DB가 정한다.
 * ValidationPipe의 whitelist가 여기 없는 필드를 조용히 떨어뜨린다.
 */
export class CreateCategoryDto {
	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_NAME_LENGTH)
	name!: string;

	@IsOptional()
	@IsString()
	@MaxLength(MAX_COLOR_LENGTH)
	color?: string | null;
}

/** `updateCategory`: 바꿀 필드만(이름·색). 색을 비우려면 `color: null` */
export class UpdateCategoryDto {
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_NAME_LENGTH)
	name?: string;

	@IsOptional()
	@IsString()
	@MaxLength(MAX_COLOR_LENGTH)
	color?: string | null;
}

/** `upsertCategories`의 한 행: id가 있으면 내 카테고리를 덮어쓰고, 없으면 새로 만든다 */
export class UpsertCategoryDto extends CreateCategoryDto {
	@IsOptional()
	@IsInt()
	@Min(1)
	@Max(MAX_ID)
	id?: number;
}
