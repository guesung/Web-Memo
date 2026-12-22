import { IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";

/** 본문 길이 상한. 탈퇴 설문은 여러 답을 JSON 한 문자열로 보내지만 수 KB를 넘지 않는다 */
const MAX_CONTENT_LENGTH = 10_000;
const MAX_EMAIL_LENGTH = 320;
const MAX_SOURCE_PATH_LENGTH = 2_000;

/**
 * `insertFeedback`: 새 피드백. 필수는 content.
 * @description `user_id`는 토큰의 사용자(없으면 익명)이고 `id`·`created_at`은 DB가 정하므로 받지 않는다 —
 * ValidationPipe의 whitelist가 여기 없는 필드를 조용히 떨어뜨린다.
 */
export class SubmitFeedbackDto {
	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_CONTENT_LENGTH)
	content!: string;

	/** 회신받을 주소(선택). 형식은 검사하지 않는다 — 원본과 같고, 틀려도 피드백 자체는 받아야 한다 */
	@IsOptional()
	@IsString()
	@MaxLength(MAX_EMAIL_LENGTH)
	email?: string | null;

	/** 피드백이 들어온 페이지의 경로 */
	@IsOptional()
	@IsString()
	@MaxLength(MAX_SOURCE_PATH_LENGTH)
	source_path?: string | null;
}
