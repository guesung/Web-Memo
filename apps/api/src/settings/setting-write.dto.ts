import { IsOptional, IsString, Matches, MaxLength } from "class-validator";
import { IsOptionalBoolean } from "../common/validators.js";

/** 메일 주소 길이 상한(RFC 5321) */
const MAX_EMAIL_LENGTH = 320;

/** 웹·API의 주간 리포트 메일 주소 검사와 같은 모양. 공백 없이 `a@b.c` 형태 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * `upsertSetting`: 바꿀 설정만 보낸다(보낸 필드만 덮어쓰고 나머지는 그대로 둔다).
 * @description `user_id`는 토큰의 사용자이고 `id`는 DB가 정하므로 받지 않는다 — ValidationPipe의 whitelist가 여기 없는 필드를 떨어뜨린다.
 */
export class UpsertSettingDto {
	@IsOptionalBoolean()
	show_impression?: boolean;

	@IsOptionalBoolean()
	show_action_item?: boolean;

	@IsOptionalBoolean()
	truncate_memo_content?: boolean;

	@IsOptionalBoolean()
	show_summary?: boolean;

	@IsOptionalBoolean()
	show_ai_chat?: boolean;

	@IsOptionalBoolean()
	weekly_report_enabled?: boolean;

	/** 비우려면 `null`. 값이 있으면 메일 주소 모양이어야 한다 */
	@IsOptional()
	@IsString()
	@MaxLength(MAX_EMAIL_LENGTH)
	@Matches(EMAIL_PATTERN, {
		message: "weekly_report_email이 메일 주소 형식이 아닙니다",
	})
	weekly_report_email?: string | null;
}
