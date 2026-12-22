import {
	BadRequestException,
	Body,
	Controller,
	Delete,
	Get,
	Logger,
	Param,
	Patch,
	Post,
	UseFilters,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { type DbErrorCodes, runDb } from "../common/db-errors.js";
import { InvalidBodyFilter } from "../memos/invalid-body.filter.js";
import { parseMemoId } from "../memos/memo-read-query.js";
import { ApiUserController } from "../openapi/api-docs.js";
import { NotificationSchedulesStore } from "./notification-schedules.store.js";
import {
	CreateNotificationScheduleDto,
	UpdateNotificationScheduleDto,
} from "./notification-write.dto.js";

const ERROR_CODES: DbErrorCodes = {
	invalid: "invalid_notification_schedule",
	conflict: "schedule_duplicate",
	checkViolation: "schedule_limit_reached",
};

/** 경로의 알림 시각 id. 양의 정수가 아니면 400 `{ error: "invalid_query" }` */
const readId = (rawId: string): number => {
	const id = parseMemoId(rawId);

	if (id === null) {
		throw new BadRequestException({
			error: "invalid_query",
			message: "id는 양의 정수여야 합니다",
		});
	}

	return id;
};

/**
 * 내 알림 시각(리마인더, 최대 5개). 로그인 사용자만 부르고 소유자는 항상 토큰의 사용자다.
 * @description 앱 `useNotificationSchedules`의 호출과 1:1이고 응답은 `{ data }`(원본 supabase-js의 `data`와 같은 모양)이다.
 * 같은 시각이 이미 있으면 409 `{ error: "schedule_duplicate" }`(원본 23505), 5개를 넘기면 409 `{ error: "schedule_limit_reached" }`(원본 23514).
 * 잘못된 본문은 400 `{ error: "invalid_body" | "invalid_notification_schedule", message }`, 그 밖의 실패는 500 `{ error: "internal_error" }`.
 */
@ApiUserController("Notifications")
@Controller("notification-schedules")
@UseGuards(SupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class NotificationSchedulesController {
	private readonly logger = new Logger(NotificationSchedulesController.name);

	constructor(private readonly store: NotificationSchedulesStore) {}

	/** `select("id, notifyTime, isEnabled").order("notifyTime")`: `{ data: [{ id, notifyTime: "HH:MM:SS", isEnabled }] }` */
	@Get()
	async list(@CurrentUser() user: AuthUser) {
		return runDb(this.logger, "알림 시각 조회", ERROR_CODES, async () => ({
			data: await this.store.list(user.id),
		}));
	}

	/** `insert({ notifyTime })`: 본문 `{ notifyTime: "HH:MM" }` → 201 `{ data: null }` */
	@Post()
	async create(
		@CurrentUser() user: AuthUser,
		@Body() body: CreateNotificationScheduleDto,
	) {
		return runDb(this.logger, "알림 시각 추가", ERROR_CODES, async () => {
			await this.store.insert(user.id, body.notifyTime);

			return { data: null };
		});
	}

	/**
	 * `update({ notifyTime })`·`update({ isEnabled })`: 본문은 바꿀 필드만 `{ notifyTime?, isEnabled? }`(최소 1개) → `{ data: null }`.
	 * @description 없거나 남의 알림이면 아무것도 바뀌지 않고 같은 응답이다(원본 RLS와 같음).
	 */
	@Patch(":id")
	async update(
		@CurrentUser() user: AuthUser,
		@Param("id") rawId: string,
		@Body() body: UpdateNotificationScheduleDto,
	) {
		const id = readId(rawId);

		return runDb(this.logger, "알림 시각 수정", ERROR_CODES, async () => {
			await this.store.update(user.id, id, body);

			return { data: null };
		});
	}

	/** `delete().eq("id", id)`: `{ data: null }`. 없거나 남의 알림이어도 같은 응답이다 */
	@Delete(":id")
	async remove(@CurrentUser() user: AuthUser, @Param("id") rawId: string) {
		const id = readId(rawId);

		return runDb(this.logger, "알림 시각 삭제", ERROR_CODES, async () => {
			await this.store.remove(user.id, id);

			return { data: null };
		});
	}
}
