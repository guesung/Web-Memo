import { API_SERVER, SUPABASE } from "../../constants";
import type { MemoSupabaseClient } from "../../types";
import type { Json } from "../../types/supabase";
import { ApiRequestError, requestApiResult } from "../apiServer";

/** 관리자 조회에 사용하는 IFAdminStats 데이터 계약이다. */
export interface IFAdminStats {
	totalUsers: number;
	totalMemos: number;
	todayMemos: number;
	weeklyMemos: number;
	monthlyMemos: number;
	quarterlyMemos: number;
}

/** 관리자 조회에 사용하는 IFActiveUsersStats 데이터 계약이다. */
export interface IFActiveUsersStats {
	dailyActiveUsers: number;
	weeklyActiveUsers: number;
	monthlyActiveUsers: number;
}

/** 관리자 조회에 사용하는 IFUserGrowthData 데이터 계약이다. */
export interface IFUserGrowthData {
	date: string;
	count: number;
}

/** 관리자 조회에 사용하는 IFAdminUser 데이터 계약이다. */
export interface IFAdminUser {
	user_id: string;
	email: string | null;
	nickname: string | null;
	created_at: string;
	memo_count: number;
	/**
	 * 마지막으로 메모를 만들거나 고친 시각. 메모가 한 건도 없으면 null이다.
	 * @description 로그인 시각(auth.users.last_sign_in_at)이 아니다. 세션이 오래 유지되는
	 * 서비스라 그 값은 매일 쓰는 사람도 몇 달 전으로 찍힌다.
	 */
	last_activity_at: string | null;
}

/** 관리자 조회에 사용하는 IFAdminUsersResponse 데이터 계약이다. */
export interface IFAdminUsersResponse {
	users: IFAdminUser[];
	totalCount: number;
}

/** 관리자 화면이 읽어가는 피드백 한 건. `id`는 bigint라 number다. */
export interface IFFeedback {
	id: number;
	content: string | null;
	user_id: string | null;
	email: string | null;
	created_at: string;
}

/** 피드백 목록 조회 조건. 검색어는 내용(content)에만 걸린다. */
export interface IFGetFeedbacksParams {
	searchQuery?: string;
	page?: number;
	pageSize?: number;
}

/** 피드백 목록 조회 결과. `count`는 필터를 적용한 전체 건수다. */
export interface IFFeedbacksResponse {
	data: IFFeedback[];
	count: number;
}

/** API 서버가 받는 피드백 페이지 크기의 상한. 넘기면 400이라 100으로 줄여 보낸다. */
const MAX_API_FEEDBACK_PAGE_SIZE = 100;

type IFWeeklyRetentionRow = {
	cohort_week: string;
	cohort_size: number;
	week_offset: number;
	active_users: number;
};

type IFMonthlyRewriteRateRow = {
	cohort_month: string;
	new_writers: number;
	rewriters: number;
	incomplete: boolean;
};

/** 피드백 목록의 기본 페이지 크기 */
export const FEEDBACK_PAGE_SIZE = 25;

/** 관리자 조회에 사용하는 IFGetAdminUsersParams 데이터 계약이다. */
export interface IFGetAdminUsersParams {
	searchQuery?: string;
}

/** 대시보드 통계 RPC 인자 */
export interface IFAdminStatsParams {
	/** true면 관리자 본인의 데이터도 센다. 생략하면 뺀다. */
	includeAdmin?: boolean;
}

/** 사용자 증가 추이 RPC 인자 */
export interface IFUserGrowthParams extends IFAdminStatsParams {
	/** 오늘로부터 거슬러 올라갈 일수 */
	daysAgo?: number;
}

/** GA 일별 지표 조회 인자 */
export interface IFGaDailyMetricsParams {
	/** 적재된 최신 날짜부터 거슬러 올라갈 일수. DB가 1~365로 보정한다. */
	days?: number;
}

/** 주간 리텐션 조회 인자 */
export interface IFWeeklyRetentionParams {
	/** 기준 주의 시작일(토요일, YYYY-MM-DD). `getLastCompleteWeekStart()`가 만든다. */
	weekStart: string;
	/** 기준 주를 포함해 몇 주 전 코호트까지 볼지 */
	weeks?: number;
}

/** 원본 RPC가 관리자가 아닐 때 돌려주던 오류 메시지. API의 403 forbidden을 같은 의미로 되돌릴 때 쓴다. */
const ADMIN_FORBIDDEN_MESSAGE = "Unauthorized: Admin access required";

type TAdminQuery = Record<string, string | number | boolean | undefined>;

/**
 * 관리자 통계와 사용자 및 피드백 조회를 처리한다.
 * @description `API_SERVER.dataApi.admin`이 켜져 있으면 API 서버(`/admin/*`)로, 꺼져 있으면 Supabase RPC로 처리한다.
 * 통계·사용자 조회는 `{ data, error }`를 돌려주고, 피드백 조회는 실패하면 던진다. 두 경로가 같다.
 */
export class AdminService {
	supabaseClient: MemoSupabaseClient;

	constructor(supabaseClient: MemoSupabaseClient) {
		this.supabaseClient = supabaseClient;
	}

	/** API 서버를 부르고, 403 forbidden은 원본 RPC의 관리자 아님 오류 메시지로 바꾼다. */
	private requestAdmin = async <TData>(path: string, query?: TAdminQuery) => {
		const result = await requestApiResult<TData>(this.supabaseClient, path, {
			query,
		});

		if (
			result.error instanceof ApiRequestError &&
			result.error.status === 403
		) {
			return { data: null, error: new Error(ADMIN_FORBIDDEN_MESSAGE) };
		}

		return result;
	};

	getAdminStats = async ({ includeAdmin = false }: IFAdminStatsParams = {}) =>
		API_SERVER.dataApi.admin
			? this.requestAdmin<Json>("/admin/stats", { includeAdmin })
			: this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_admin_stats", {
						include_admin: includeAdmin,
					});

	getUserGrowth = async ({
		daysAgo = 30,
		includeAdmin = false,
	}: IFUserGrowthParams = {}) =>
		API_SERVER.dataApi.admin
			? this.requestAdmin<Json>("/admin/user-growth", { daysAgo, includeAdmin })
			: this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_user_growth", {
						days_ago: daysAgo,
						include_admin: includeAdmin,
					});

	getActiveUsersStats = async ({
		includeAdmin = false,
	}: IFAdminStatsParams = {}) =>
		API_SERVER.dataApi.admin
			? this.requestAdmin<Json>("/admin/active-users-stats", { includeAdmin })
			: this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_active_users_stats", {
						include_admin: includeAdmin,
					});

	/**
	 * GA 일별 지표(이벤트별 사용자·발생 수와 active_users)를 읽는다.
	 * @description `memo.ga_daily_metrics`는 직접 읽을 수 없어 관리자 검사를 하는 RPC로만 읽는다.
	 * `metric`은 GA 이벤트 이름이거나 `active_users`(events는 null)다.
	 */
	getGaDailyMetrics = async ({ days = 90 }: IFGaDailyMetricsParams = {}) =>
		API_SERVER.dataApi.admin
			? this.requestAdmin<Json>("/admin/ga-daily-metrics", { days })
			: this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_admin_ga_daily_metrics", { p_days: days });

	/** 주간 코호트 리텐션. 정의는 `memo.weekly_creation_retention`이 갖는다. */
	getWeeklyRetention = async ({
		weekStart,
		weeks = 8,
	}: IFWeeklyRetentionParams) =>
		API_SERVER.dataApi.admin
			? this.requestAdmin<IFWeeklyRetentionRow[]>("/admin/weekly-retention", {
					weekStart,
					weeks,
				})
			: this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_admin_weekly_retention", {
						p_week_start: weekStart,
						p_weeks: weeks,
					});

	/** 첫 메모를 쓴 달별 신규 작성자 수와, 첫 메모 +7~30일에 메모를 더 만든 사람 수. */
	getMonthlyRewriteRate = async () =>
		API_SERVER.dataApi.admin
			? this.requestAdmin<IFMonthlyRewriteRateRow[]>(
					"/admin/monthly-rewrite-rate",
				)
			: this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_admin_monthly_rewrite_rate");

	getUsers = async ({ searchQuery }: IFGetAdminUsersParams = {}) =>
		API_SERVER.dataApi.admin
			? this.requestAdmin<Json>("/admin/users", {
					searchQuery: searchQuery || undefined,
				})
			: this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_admin_users", {
						search_query: searchQuery || undefined,
					});

	/**
	 * 피드백 목록을 최신순으로 읽는다.
	 * @description `feedback.feedbacks`에는 SELECT 정책이 없어 클라이언트가 직접 읽을 수 없다.
	 * 관리자 여부를 함수 안에서 판정하는 SECURITY DEFINER RPC로만 읽는다.
	 */
	getFeedbacks = async ({
		searchQuery,
		page = 1,
		pageSize = FEEDBACK_PAGE_SIZE,
	}: IFGetFeedbacksParams = {}): Promise<IFFeedbacksResponse> => {
		const { data, error } = API_SERVER.dataApi.admin
			? await this.requestAdmin<IFFeedbacksResponse>("/admin/feedbacks", {
					searchQuery: searchQuery || undefined,
					page,
					pageSize: Math.min(pageSize, MAX_API_FEEDBACK_PAGE_SIZE),
				})
			: await this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_admin_feedbacks", {
						search_query: searchQuery || undefined,
						page_offset: (page - 1) * pageSize,
						page_limit: pageSize,
					});

		if (error) {
			throw new Error(error.message);
		}

		const response = data as IFFeedbacksResponse | null;

		return { data: response?.data ?? [], count: response?.count ?? 0 };
	};

	/**
	 * 피드백 한 건을 id로 읽는다.
	 * @description 슬랙 알림의 `?id=` 링크로 들어왔는데 그 행이 현재 페이지에 없을 때 쓴다.
	 */
	getFeedback = async (id: number): Promise<IFFeedback | null> => {
		const { data, error } = API_SERVER.dataApi.admin
			? await this.requestAdmin<IFFeedback | null>(`/admin/feedbacks/${id}`)
			: await this.supabaseClient
					.schema(SUPABASE.schema.memo)
					.rpc("get_admin_feedback", {
						feedback_id: id,
					});

		if (error) {
			throw new Error(error.message);
		}

		return (data as IFFeedback | null) ?? null;
	};

	checkIsAdmin = async (userId: string) =>
		API_SERVER.dataApi.admin
			? this.checkIsAdminFromApi()
			: this.checkIsAdminFromSupabase(userId);

	private checkIsAdminFromApi = async () => {
		const { data } = await requestApiResult<boolean>(
			this.supabaseClient,
			"/admin/me",
		);
		return data === true;
	};

	private checkIsAdminFromSupabase = async (userId: string) => {
		const { data } = await this.supabaseClient
			.schema(SUPABASE.schema.memo)
			.from("profiles")
			.select("*")
			.eq("user_id", userId)
			.single();
		return (data as { role?: string } | null)?.role === "admin";
	};
}
