import {
	BadRequestException,
	Body,
	ConflictException,
	Controller,
	Delete,
	Logger,
	Put,
	Query,
	UseFilters,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { type DbErrorCodes, runDb } from "../common/db-errors.js";
import { InvalidBodyFilter } from "../memos/invalid-body.filter.js";
import { ApiUserController } from "../openapi/api-docs.js";
import {
	MAX_PUSH_TOKEN_LENGTH,
	UpsertPushTokenDto,
} from "./notification-write.dto.js";
import { PushTokensStore } from "./push-tokens.store.js";

const ERROR_CODES: DbErrorCodes = { invalid: "invalid_push_token" };

/** 쿼리의 토큰. 비었거나 문자열이 아니거나 너무 길면 400 `{ error: "invalid_query" }` */
const readToken = (raw: unknown): string => {
	if (
		typeof raw !== "string" ||
		raw === "" ||
		raw.length > MAX_PUSH_TOKEN_LENGTH
	) {
		throw new BadRequestException({
			error: "invalid_query",
			message: "token은 1~512자 문자열이어야 합니다",
		});
	}

	return raw;
};

/**
 * 내 기기의 푸시 토큰. 로그인 사용자만 부르고 소유자는 항상 토큰의 사용자다.
 * @description 앱 `registerPushToken`·`removePushToken`과 1:1이다. 응답은 `{ data: null }`(원본도 데이터를 돌려주지 않는다).
 * 잘못된 본문은 400 `{ error: "invalid_body" | "invalid_push_token", message }`, 그 밖의 실패는 500 `{ error: "internal_error" }`.
 */
@ApiUserController("Notifications")
@Controller("push-tokens")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class PushTokensController {
	private readonly logger = new Logger(PushTokensController.name);

	constructor(private readonly store: PushTokensStore) {}

	/**
	 * `upsert({ token, platform }, onConflict: token)`: 본문 `{ token, platform }` → `{ data: null }`.
	 * @description 이미 다른 사용자가 등록한 토큰이면 409 `{ error: "push_token_taken" }` — 남의 기기 등록을 가로채지 않는다(원본 RLS와 같은 결과).
	 */
	@Put()
	async upsert(
		@CurrentUser() user: AuthUser,
		@Body() body: UpsertPushTokenDto,
	) {
		return runDb(this.logger, "푸시 토큰 저장", ERROR_CODES, async () => {
			const saved = await this.store.upsert(user.id, body.token, body.platform);

			if (!saved) {
				throw new ConflictException({ error: "push_token_taken" });
			}

			return { data: null };
		});
	}

	/**
	 * `delete().eq("token", token)`: `?token=` → `{ data: null }`. 내 토큰만 지우고, 없거나 남의 토큰이어도 같은 응답이다(로그아웃을 막지 않는다).
	 * @description 토큰에 `[`·`]`가 들어 있으니 호출 쪽은 `encodeURIComponent`로 보낸다.
	 */
	@Delete()
	async remove(
		@CurrentUser() user: AuthUser,
		@Query("token") rawToken: unknown,
	) {
		const token = readToken(rawToken);

		return runDb(this.logger, "푸시 토큰 삭제", ERROR_CODES, async () => {
			await this.store.remove(user.id, token);

			return { data: null };
		});
	}
}
