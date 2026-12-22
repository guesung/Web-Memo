import {
	Body,
	Controller,
	Get,
	Logger,
	Put,
	UseFilters,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { type DbErrorCodes, runDb } from "../common/db-errors.js";
import { InvalidBodyFilter } from "../memos/invalid-body.filter.js";
import { ApiUserController } from "../openapi/api-docs.js";
import { UpsertSettingDto } from "./setting-write.dto.js";
import { SettingsStore } from "./settings.store.js";

const ERROR_CODES: DbErrorCodes = { invalid: "invalid_setting" };

/**
 * 내 메모 설정. 로그인 사용자(Supabase 액세스 토큰)만 부르고, 소유자는 항상 토큰의 사용자다.
 * @description 클라이언트 `SettingService`의 메서드와 1:1이다. 응답은 `{ data }`이고 `data`는 원본 supabase-js 호출 결과의 `data`와 같은 모양이다.
 * 잘못된 본문은 400 `{ error: "invalid_body" | "invalid_setting", message }`, 그 밖의 실패는 500 `{ error: "internal_error" }`.
 */
@ApiUserController("Settings")
@Controller("settings")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class SettingsController {
	private readonly logger = new Logger(SettingsController.name);

	constructor(private readonly settingsStore: SettingsStore) {}

	/** `getSetting`: `{ data: Setting | null }` — 저장한 적이 없으면 `null` */
	@Get()
	async get(@CurrentUser() user: AuthUser) {
		return runDb(this.logger, "설정 조회", ERROR_CODES, async () => ({
			data: await this.settingsStore.find(user.id),
		}));
	}

	/** `upsertSetting`: 본문은 바꿀 필드만(최소 1개) → `{ data: Setting }` 저장된 행 */
	@Put()
	async upsert(@CurrentUser() user: AuthUser, @Body() body: UpsertSettingDto) {
		return runDb(this.logger, "설정 저장", ERROR_CODES, async () => ({
			data: await this.settingsStore.upsert(user.id, body),
		}));
	}
}
