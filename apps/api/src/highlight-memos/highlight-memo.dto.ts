import { IsInt, IsNotEmpty, IsString, Max, Min } from "class-validator";

/** `HighlightMemoService.create`: 하이라이트에서 메모를 만든다. 메모가 비어 있으면(공백만 포함) DB가 거절한다 */
export class CreateHighlightMemoDto {
	@IsInt()
	@Min(1)
	@Max(Number.MAX_SAFE_INTEGER)
	highlightId!: number;

	@IsString()
	@IsNotEmpty()
	memo!: string;
}
