import { parseWeeklyJobBody } from "./parse-job-body.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";

describe("parseWeeklyJobBody", () => {
	it("pg_cron이 보내는 빈 객체와 본문 없음은 정기 report 모드다", () => {
		const expected = {
			ok: true,
			job: {
				kind: "report",
				options: { weekStart: undefined, userId: undefined },
			},
		};

		expect(parseWeeklyJobBody({})).toEqual(expected);
		expect(parseWeeklyJobBody(undefined)).toEqual(expected);
	});

	it("수동 재발송의 weekStart·userId를 그대로 넘긴다", () => {
		expect(
			parseWeeklyJobBody({ weekStart: "2026-11-14", userId: USER_ID }),
		).toEqual({
			ok: true,
			job: {
				kind: "report",
				options: { weekStart: "2026-11-14", userId: USER_ID },
			},
		});
	});

	it("kind가 resurface면 resurface 모드로 resurfaceLimit·userId를 넘긴다", () => {
		expect(
			parseWeeklyJobBody({ kind: "resurface", resurfaceLimit: 50 }),
		).toEqual({
			ok: true,
			job: {
				kind: "resurface",
				options: { resurfaceLimit: 50, userId: undefined },
			},
		});
	});

	it("kind가 report·resurface가 아니면 invalid_kind", () => {
		expect(parseWeeklyJobBody({ kind: "daily" })).toEqual({
			ok: false,
			error: "invalid_kind",
		});
	});

	it.each([0, -1, 1.5, "10", null])(
		"resurfaceLimit %s는 invalid_resurface_limit",
		(resurfaceLimit) => {
			expect(parseWeeklyJobBody({ kind: "resurface", resurfaceLimit })).toEqual(
				{
					ok: false,
					error: "invalid_resurface_limit",
				},
			);
		},
	);

	it("kind 없이 resurfaceLimit만 주면 resurface_limit_requires_kind", () => {
		expect(parseWeeklyJobBody({ resurfaceLimit: 5 })).toEqual({
			ok: false,
			error: "resurface_limit_requires_kind",
		});
	});

	it("테스트 모드는 정기 발송으로 바꾸지 않고 거절한다", () => {
		expect(parseWeeklyJobBody({ mode: "test", kind: "report" })).toEqual({
			ok: false,
			error: "test_mode_not_supported",
		});
	});

	it.each(["2026-13-45", "2026/11/14", "abc", 20261114])(
		"weekStart %s는 조용히 무시하지 않고 invalid_week_start",
		(weekStart) => {
			expect(parseWeeklyJobBody({ weekStart })).toEqual({
				ok: false,
				error: "invalid_week_start",
			});
		},
	);

	it("userId가 uuid가 아니면 invalid_user_id", () => {
		expect(parseWeeklyJobBody({ userId: "not-a-uuid" })).toEqual({
			ok: false,
			error: "invalid_user_id",
		});
	});
});
