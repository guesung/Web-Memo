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
import { NotificationSettingsStore } from "./notification-settings.store.js";
import { UpsertNotificationSettingDto } from "./notification-write.dto.js";

const ERROR_CODES: DbErrorCodes = { invalid: "invalid_notification_setting" };

/**
 * 내 알림 설정(기기 시간대). 로그인 사용자만 부르고 소유자는 항상 토큰의 사용자다.
 * @description 앱 `syncNotificationTimezone`의 두 호출과 1:1이다. 응답은 `{ data }`(원본 supabase-js의 `data`와 같은 모양).
 * 잘못된 본문은 400 `{ error: "invalid_body" | "invalid_notification_setting", message }`, 그 밖의 실패는 500 `{ error: "internal_error" }`.
 */
@ApiUserController("Notifications")
@Controller("notification-settings")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class NotificationSettingsController {
	private readonly logger = new Logger(NotificationSettingsController.name);

	constructor(private readonly store: NotificationSettingsStore) {}

	/** `select("timezone").maybeSingle()`: `{ data: { timezone } | null }` — 저장한 적이 없으면 `null` */
	@Get()
	async get(@CurrentUser() user: AuthUser) {
		return runDb(this.logger, "알림 설정 조회", ERROR_CODES, async () => ({
			data: await this.store.find(user.id),
		}));
	}

	/** `upsert({ timezone })`: 본문 `{ timezone }`(시간대 이름) → `{ data: null }`(원본도 데이터를 돌려주지 않는다) */
	@Put()
	async upsert(
		@CurrentUser() user: AuthUser,
		@Body() body: UpsertNotificationSettingDto,
	) {
		return runDb(this.logger, "알림 설정 저장", ERROR_CODES, async () => {
			await this.store.upsertTimezone(user.id, body.timezone);

			return { data: null };
		});
	}
}
