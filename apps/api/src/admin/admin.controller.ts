import {
	Controller,
	Get,
	Logger,
	Param,
	Query,
	UseFilters,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { runDb } from "../common/db-errors.js";
import { InvalidBodyFilter } from "../memos/invalid-body.filter.js";
import { ApiUserController } from "../openapi/api-docs.js";
import { AdminGuard } from "./admin.guard.js";
import { AdminStore } from "./admin.store.js";
import {
	readAdminFeedbacksQuery,
	readAdminUsersQuery,
	readFeedbackId,
	readGaDailyMetricsQuery,
	readIncludeAdmin,
	readUserGrowthQuery,
	readWeeklyRetentionQuery,
} from "./admin-query.js";

const ERROR_CODES = { invalid: "invalid_query" };

/**
 * 관리자 대시보드·사용자·피드백 조회. 관리자만 부른다(`SupabaseAuthGuard` → `AdminGuard`).
 * @description 클라이언트 `AdminService`의 RPC 9개와 1:1이다. 응답은 `{ data }`이고 `data`는 원본 RPC가 돌려주던 값과 같은 모양이다.
 * 실패: 토큰 없음 401 `{ error: "unauthorized" }`, 관리자 아님 403 `{ error: "forbidden" }`, 잘못된 쿼리 400 `{ error: "invalid_query", message }`,
 * 그 밖의 실패는 500 `{ error: "internal_error" }`. 읽기 전용이라 쓰기 엔드포인트는 없다.
 */
@ApiUserController("Admin")
@Controller("admin")
@UseGuards(SupabaseAuthGuard, AdminGuard)
@UseFilters(InvalidBodyFilter)
export class AdminController {
	private readonly logger = new Logger(AdminController.name);

	constructor(private readonly adminStore: AdminStore) {}

	/** `get_admin_stats`: `?includeAdmin=` → `{ data: { totalUsers, totalMemos, todayMemos, weeklyMemos, monthlyMemos, quarterlyMemos } }` */
	@Get("stats")
	async stats(
		@CurrentUser() user: AuthUser,
		@Query() query: Record<string, unknown>,
	) {
		const includeAdmin = readIncludeAdmin(query);

		return runDb(this.logger, "관리자 통계", ERROR_CODES, async () => ({
			data: await this.adminStore.stats(user.id, includeAdmin),
		}));
	}

	/** `get_user_growth`: `?daysAgo=30&includeAdmin=` → `{ data: [{ date: "2026-11-22 00:00:00", count }] }`(날짜는 원본 RPC의 `timestamp::text` 그대로) */
	@Get("user-growth")
	async userGrowth(
		@CurrentUser() user: AuthUser,
		@Query() query: Record<string, unknown>,
	) {
		const { daysAgo, includeAdmin } = readUserGrowthQuery(query);

		return runDb(this.logger, "가입자 추이", ERROR_CODES, async () => ({
			data: await this.adminStore.userGrowth(user.id, daysAgo, includeAdmin),
		}));
	}

	/** `get_active_users_stats`: `?includeAdmin=` → `{ data: { dailyActiveUsers, weeklyActiveUsers, monthlyActiveUsers } }` */
	@Get("active-users-stats")
	async activeUsersStats(
		@CurrentUser() user: AuthUser,
		@Query() query: Record<string, unknown>,
	) {
		const includeAdmin = readIncludeAdmin(query);

		return runDb(this.logger, "활성 사용자 통계", ERROR_CODES, async () => ({
			data: await this.adminStore.activeUsersStats(user.id, includeAdmin),
		}));
	}

	/** `get_admin_ga_daily_metrics`: `?days=90` → `{ data: [{ date, metric, users, events }] }` */
	@Get("ga-daily-metrics")
	async gaDailyMetrics(
		@CurrentUser() user: AuthUser,
		@Query() query: Record<string, unknown>,
	) {
		const { days } = readGaDailyMetricsQuery(query);

		return runDb(this.logger, "GA 일별 지표", ERROR_CODES, async () => ({
			data: await this.adminStore.gaDailyMetrics(user.id, days),
		}));
	}

	/** `get_admin_weekly_retention`: `?weekStart=YYYY-MM-DD&weeks=8` → `{ data: [{ cohort_week, cohort_size, week_offset, active_users }] }` */
	@Get("weekly-retention")
	async weeklyRetention(
		@CurrentUser() user: AuthUser,
		@Query() query: Record<string, unknown>,
	) {
		const { weekStart, weeks } = readWeeklyRetentionQuery(query);

		return runDb(this.logger, "주간 리텐션", ERROR_CODES, async () => ({
			data: await this.adminStore.weeklyRetention(user.id, weekStart, weeks),
		}));
	}

	/** `get_admin_monthly_rewrite_rate`: `{ data: [{ cohort_month, new_writers, rewriters, incomplete }] }` */
	@Get("monthly-rewrite-rate")
	async monthlyRewriteRate(@CurrentUser() user: AuthUser) {
		return runDb(this.logger, "월별 재작성률", ERROR_CODES, async () => ({
			data: await this.adminStore.monthlyRewriteRate(user.id),
		}));
	}

	/** `get_admin_users`: `?searchQuery=` → `{ data: { users: [{ user_id, email, nickname, created_at, memo_count, last_activity_at }], totalCount } }` */
	@Get("users")
	async users(
		@CurrentUser() user: AuthUser,
		@Query() query: Record<string, unknown>,
	) {
		const { searchQuery } = readAdminUsersQuery(query);

		return runDb(this.logger, "사용자 목록", ERROR_CODES, async () => ({
			data: await this.adminStore.users(user.id, searchQuery),
		}));
	}

	/**
	 * `get_admin_feedbacks`: `?searchQuery=&page=1&pageSize=25` → `{ data: { data: [{ id, content, user_id, email, created_at }], count } }`.
	 * @description 안쪽 `data`·`count`는 원본 RPC가 돌려주던 모양 그대로다(`count`는 필터를 적용한 전체 건수).
	 */
	@Get("feedbacks")
	async feedbacks(
		@CurrentUser() user: AuthUser,
		@Query() query: Record<string, unknown>,
	) {
		const { searchQuery, pageOffset, pageLimit } =
			readAdminFeedbacksQuery(query);

		return runDb(this.logger, "피드백 목록", ERROR_CODES, async () => ({
			data: await this.adminStore.feedbacks(
				user.id,
				searchQuery,
				pageOffset,
				pageLimit,
			),
		}));
	}

	/** `get_admin_feedback`: `{ data: { id, content, user_id, email, created_at } | null }`(없는 id는 404가 아니라 null, 원본과 같음) */
	@Get("feedbacks/:id")
	async feedback(@CurrentUser() user: AuthUser, @Param("id") rawId: string) {
		const id = readFeedbackId(rawId);

		return runDb(this.logger, "피드백 한 건", ERROR_CODES, async () => ({
			data: await this.adminStore.feedback(user.id, id),
		}));
	}
}
