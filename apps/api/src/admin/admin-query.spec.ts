import { BadRequestException } from "@nestjs/common";
import {
	readAdminFeedbacksQuery,
	readAdminUsersQuery,
	readFeedbackId,
	readGaDailyMetricsQuery,
	readIncludeAdmin,
	readUserGrowthQuery,
	readWeeklyRetentionQuery,
} from "./admin-query.js";

const rejects = (run: () => unknown) => {
	try {
		run();
	} catch (error) {
		expect(error).toBeInstanceOf(BadRequestException);
		expect((error as BadRequestException).getResponse()).toMatchObject({
			error: "invalid_query",
		});

		return;
	}

	throw new Error("거절돼야 합니다");
};

describe("관리자 쿼리 파싱", () => {
	it("includeAdmin: 생략·false는 false, true는 true, 그 밖은 거절", () => {
		expect(readIncludeAdmin({})).toBe(false);
		expect(readIncludeAdmin({ includeAdmin: "false" })).toBe(false);
		expect(readIncludeAdmin({ includeAdmin: "true" })).toBe(true);
		rejects(() => readIncludeAdmin({ includeAdmin: "1" }));
		rejects(() => readIncludeAdmin({ includeAdmin: ["true", "true"] }));
	});

	it("user-growth: 기본 30일, 0~3650 정수만", () => {
		expect(readUserGrowthQuery({})).toEqual({
			daysAgo: 30,
			includeAdmin: false,
		});
		expect(readUserGrowthQuery({ daysAgo: "0", includeAdmin: "true" })).toEqual(
			{
				daysAgo: 0,
				includeAdmin: true,
			},
		);
		rejects(() => readUserGrowthQuery({ daysAgo: "-1" }));
		rejects(() => readUserGrowthQuery({ daysAgo: "3651" }));
		rejects(() => readUserGrowthQuery({ daysAgo: "3.5" }));
		rejects(() => readUserGrowthQuery({ daysAgo: "abc" }));
	});

	it("ga-daily-metrics: 기본 90, 정수가 아니면 거절", () => {
		expect(readGaDailyMetricsQuery({})).toEqual({ days: 90 });
		expect(readGaDailyMetricsQuery({ days: "7" })).toEqual({ days: 7 });
		rejects(() => readGaDailyMetricsQuery({ days: "x" }));
	});

	it("weekly-retention: weekStart 필수·실제 날짜, weeks 기본 8·1~520", () => {
		expect(readWeeklyRetentionQuery({ weekStart: "2026-12-12" })).toEqual({
			weekStart: "2026-12-12",
			weeks: 8,
		});
		expect(
			readWeeklyRetentionQuery({ weekStart: "2026-12-12", weeks: "12" }).weeks,
		).toBe(12);
		rejects(() => readWeeklyRetentionQuery({}));
		rejects(() => readWeeklyRetentionQuery({ weekStart: "2026-02-30" }));
		rejects(() => readWeeklyRetentionQuery({ weekStart: "12/12/2026" }));
		rejects(() =>
			readWeeklyRetentionQuery({ weekStart: "2026-12-12", weeks: "0" }),
		);
		rejects(() =>
			readWeeklyRetentionQuery({ weekStart: "2026-12-12", weeks: "521" }),
		);
	});

	it("users: 빈 검색어는 검색 안 함(null), 200자 초과는 거절", () => {
		expect(readAdminUsersQuery({})).toEqual({ searchQuery: null });
		expect(readAdminUsersQuery({ searchQuery: "" })).toEqual({
			searchQuery: null,
		});
		expect(readAdminUsersQuery({ searchQuery: "kim" })).toEqual({
			searchQuery: "kim",
		});
		rejects(() => readAdminUsersQuery({ searchQuery: "a".repeat(201) }));
	});

	it("feedbacks: page·pageSize를 offset·limit로 바꾼다(기본 1페이지·25건)", () => {
		expect(readAdminFeedbacksQuery({})).toEqual({
			searchQuery: null,
			pageOffset: 0,
			pageLimit: 25,
		});
		expect(
			readAdminFeedbacksQuery({
				page: "3",
				pageSize: "10",
				searchQuery: "버그",
			}),
		).toEqual({
			searchQuery: "버그",
			pageOffset: 20,
			pageLimit: 10,
		});
		rejects(() => readAdminFeedbacksQuery({ page: "0" }));
		rejects(() => readAdminFeedbacksQuery({ pageSize: "101" }));
		rejects(() => readAdminFeedbacksQuery({ pageSize: "0" }));
		rejects(() => readAdminFeedbacksQuery({ page: "a" }));
	});

	it("feedbacks/:id: 양의 정수만", () => {
		expect(readFeedbackId("42")).toBe(42);
		rejects(() => readFeedbackId("0"));
		rejects(() => readFeedbackId("-1"));
		rejects(() => readFeedbackId("1.5"));
		rejects(() => readFeedbackId("abc"));
		rejects(() => readFeedbackId("99999999999999999999"));
	});
});
