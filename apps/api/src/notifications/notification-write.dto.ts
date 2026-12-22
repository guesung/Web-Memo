import {
	IsNotEmpty,
	IsOptional,
	IsString,
	Matches,
	MaxLength,
} from "class-validator";
import { IsOptionalBoolean, IsTimeZone } from "../common/validators.js";

/** 푸시 토큰·플랫폼 이름의 상한. Expo 토큰은 수십 자이고 플랫폼은 `ios`·`android` 같은 짧은 이름이다 */
export const MAX_PUSH_TOKEN_LENGTH = 512;
const MAX_PLATFORM_LENGTH = 32;

/** `HH:MM` 또는 `HH:MM:SS`(24시간제). 앱은 `HH:MM:00`을 보낸다 */
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const TIME_MESSAGE = "notifyTime은 HH:MM 형식이어야 합니다";

/** `syncNotificationTimezone`의 upsert: 기기 시간대 */
export class UpsertNotificationSettingDto {
	@IsTimeZone()
	timezone!: string;
}

/** `registerPushToken`의 upsert: 이 기기의 Expo 푸시 토큰. `user_id`는 토큰의 사용자이고 `updated_at`은 서버 시각이다 */
export class UpsertPushTokenDto {
	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_PUSH_TOKEN_LENGTH)
	token!: string;

	@IsString()
	@IsNotEmpty()
	@MaxLength(MAX_PLATFORM_LENGTH)
	platform!: string;
}

/** 알림 시각 추가. `user_id`는 토큰의 사용자, 켜짐 여부는 DB 기본값(true)이다 */
export class CreateNotificationScheduleDto {
	@IsString()
	@Matches(TIME_PATTERN, { message: TIME_MESSAGE })
	notifyTime!: string;
}

/** 알림 시각 수정: 시각 변경과 켜기/끄기 중 바꿀 것만 보낸다(최소 1개) */
export class UpdateNotificationScheduleDto {
	@IsOptional()
	@IsString()
	@Matches(TIME_PATTERN, { message: TIME_MESSAGE })
	notifyTime?: string;

	@IsOptionalBoolean()
	isEnabled?: boolean;
}
