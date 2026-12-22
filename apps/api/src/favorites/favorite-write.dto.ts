import { Type } from "class-transformer";
import {
	ArrayMaxSize,
	IsArray,
	IsDateString,
	IsNotEmpty,
	IsOptional,
	IsString,
	MaxLength,
	ValidateNested,
} from "class-validator";

/** 주소의 상한. 브라우저가 실제로 다루는 길이보다 넉넉하다 */
const MAX_URL_LENGTH = 4000;
const MAX_TITLE_LENGTH = 1000;

/** 한 번에 동기화할 수 있는 즐겨찾기 수. 앱이 로컬 즐겨찾기를 계정으로 올릴 때 쓴다 */
export const MAX_FAVORITE_BATCH_SIZE = 500;

/** `addFavorite`: 즐겨찾기 한 건. 파비콘은 저장하지 않고(null) 소유자·page_key는 서버가 정한다 */
export class CreateFavoriteDto {
	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_URL_LENGTH)
	url!: string;

	@IsString()
	@MaxLength(MAX_TITLE_LENGTH)
	title!: string;
}

/**
 * `updateFavorite`: 주소·제목을 함께 바꾼다. `previousUrl`은 호스트가 달라졌는지 판단하는 데만 쓴다
 * (달라지면 저장된 파비콘을 비운다).
 */
export class UpdateFavoriteDto extends CreateFavoriteDto {
	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_URL_LENGTH)
	previousUrl!: string;
}

/** `addFavorites`의 한 행. `createdAt`은 로컬에서 저장한 시각을 보존할 때 쓴다 */
export class FavoriteInputDto extends CreateFavoriteDto {
	@IsOptional()
	@IsString()
	@MaxLength(MAX_URL_LENGTH)
	favIconUrl?: string | null;

	@IsOptional()
	@IsDateString()
	createdAt?: string;
}

/** `addFavorites`: 이미 저장된 페이지는 건너뛰고 나머지를 저장한다 */
export class AddFavoritesDto {
	@IsArray()
	@ArrayMaxSize(MAX_FAVORITE_BATCH_SIZE)
	@ValidateNested({ each: true })
	@Type(() => FavoriteInputDto)
	favorites!: FavoriteInputDto[];
}
