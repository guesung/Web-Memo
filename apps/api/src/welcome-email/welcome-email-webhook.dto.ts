import { Type } from "class-transformer";
import { IsOptional, IsString, ValidateNested } from "class-validator";

/**
 * auth.users에 새로 생긴 행. 가입 트리거(memo.send_welcome_email)가 골라 보낸다
 * @description Kakao는 이메일 제공에 동의하지 않을 수 있어 email·name이 null일 수 있다.
 */
export class WelcomeEmailRecordDto {
	@IsOptional()
	@IsString()
	id?: string;

	@IsOptional()
	@IsString()
	email?: string | null;

	/** OAuth 제공자가 준 표시 이름. Apple·이메일 가입자는 대개 없다 */
	@IsOptional()
	@IsString()
	name?: string | null;
}

/** 가입 트리거(pg_net)가 보내는 본문. Edge Function send-welcome-email이 받던 것과 같다 */
export class WelcomeEmailWebhookDto {
	@IsOptional()
	@ValidateNested()
	@Type(() => WelcomeEmailRecordDto)
	record?: WelcomeEmailRecordDto;
}
