import { ForbiddenException } from "@nestjs/common";
import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { AdminStore } from "./admin.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

const dbError = (code: string, message: string) => ({
	meta: { driverAdapterError: { cause: { kind: "postgres", code, message } } },
});

const createStore = (result: unknown = { ok: true }) => {
	const queryRaw = vi.fn(async (_sql: Sql) => [{ result }]);

	return {
		store: new AdminStore({ $queryRaw: queryRaw } as unknown as PrismaService),
		queryRaw,
	};
};

describe("AdminStore", () => {
	it("읽기 9개는 사용자를 첫 인자로 넘기는 *_for_user 함수를 부른다", async () => {
		const { store, queryRaw } = createStore();

		await store.stats(USER_ID, false);
		await store.userGrowth(USER_ID, 30, false);
		await store.activeUsersStats(USER_ID, true);
		await store.gaDailyMetrics(USER_ID, 90);
		await store.weeklyRetention(USER_ID, "2026-12-12", 8);
		await store.monthlyRewriteRate(USER_ID);
		await store.users(USER_ID, null);
		await store.feedbacks(USER_ID, null, 0, 25);
		await store.feedback(USER_ID, 7);

		expect(
			queryRaw.mock.calls.map(
				([sql]) => /memo\.(\w+)\(/.exec(normalize(sql.text))?.[1],
			),
		).toEqual([
			"get_admin_stats_for_user",
			"get_user_growth_for_user",
			"get_active_users_stats_for_user",
			"get_admin_ga_daily_metrics_for_user",
			"get_admin_weekly_retention_for_user",
			"get_admin_monthly_rewrite_rate_for_user",
			"get_admin_users_for_user",
			"get_admin_feedbacks_for_user",
			"get_admin_feedback_for_user",
		]);
		for (const [sql] of queryRaw.mock.calls) {
			expect(sql.values[0]).toBe(USER_ID);
		}
	});

	it("인자를 원본 RPC의 순서대로 넘긴다", async () => {
		const { store, queryRaw } = createStore();

		await store.userGrowth(USER_ID, 14, true);
		await store.feedbacks(USER_ID, "버그", 50, 25);

		expect(queryRaw.mock.calls[0][0].values).toEqual([USER_ID, 14, true]);
		expect(queryRaw.mock.calls[1][0].values).toEqual([USER_ID, "버그", 50, 25]);
	});

	it("결과(jsonb)는 가공 없이 돌려준다", async () => {
		const { store } = createStore({ totalUsers: 3 });

		expect(await store.stats(USER_ID, false)).toEqual({ totalUsers: 3 });
	});

	it("isAdmin: DB가 true일 때만 true", async () => {
		const queryRaw = vi.fn();
		const store = new AdminStore({
			$queryRaw: queryRaw,
		} as unknown as PrismaService);

		queryRaw.mockResolvedValueOnce([{ result: true }]);
		expect(await store.isAdmin(USER_ID)).toBe(true);
		queryRaw.mockResolvedValueOnce([{ result: false }]);
		expect(await store.isAdmin(USER_ID)).toBe(false);
		queryRaw.mockResolvedValueOnce([{ result: null }]);
		expect(await store.isAdmin(USER_ID)).toBe(false);
	});

	it("원본 RPC의 관리자 아님 오류(P0001)는 403 forbidden으로 바꾼다", async () => {
		const { store, queryRaw } = createStore();

		queryRaw.mockRejectedValueOnce(
			dbError("P0001", "Unauthorized: Admin access required"),
		);

		const error = (await store
			.stats(USER_ID, false)
			.catch((e) => e)) as ForbiddenException;

		expect(error).toBeInstanceOf(ForbiddenException);
		expect(error.getResponse()).toEqual({ error: "forbidden" });
	});

	it("다른 P0001이나 알 수 없는 오류는 그대로 던진다(403으로 가리지 않는다)", async () => {
		const { store, queryRaw } = createStore();
		const other = dbError("P0001", "something else");

		queryRaw.mockRejectedValueOnce(other);

		await expect(store.stats(USER_ID, false)).rejects.toBe(other);
	});
});
