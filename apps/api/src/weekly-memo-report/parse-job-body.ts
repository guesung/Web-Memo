import type {
	RegularOptions,
	ResurfaceOptions,
} from "./weekly-memo-report.service.js";

const WEEK_START_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const USER_ID_PATTERN =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 요청 본문 검사에서 걸린 이유. 값이 응답의 `{ error }`가 된다(Edge Function 원본과 같은 코드) */
export type JobBodyError =
	| "invalid_kind"
	| "invalid_resurface_limit"
	| "resurface_limit_requires_kind"
	| "invalid_week_start"
	| "invalid_user_id"
	| "test_mode_not_supported";

export type ParsedJobBody =
	| { ok: true; job: { kind: "report"; options: RegularOptions } }
	| { ok: true; job: { kind: "resurface"; options: ResurfaceOptions } }
	| { ok: false; error: JobBodyError };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * POST /jobs/weekly-memo-report 본문을 검사한다. 본문이 비어 있어도(`{}`) 정기 report 모드다.
 * @description 응답 형태를 Edge Function 원본(`{ error: "..." }`)에 맞추려고 ValidationPipe 대신 직접 검사한다.
 * 원본과 달리 weekStart·userId 형식이 틀리면 조용히 무시하지 않고 400으로 돌려준다 — 오타가 난 채로
 * "가장 최근 기간 전체 발송"이 돌면 의도와 다른 주가 발송되기 때문이다.
 */
export const parseWeeklyJobBody = (body: unknown): ParsedJobBody => {
	const input = isRecord(body) ? body : {};
	const { kind, mode, resurfaceLimit, weekStart, userId } = input;

	if (kind !== undefined && kind !== "report" && kind !== "resurface") {
		return { ok: false, error: "invalid_kind" };
	}

	// 테스트 모드는 로그인 사용자 JWT로 인증하는 별도 경로라 이 엔드포인트가 받지 않는다.
	// 조용히 무시하면 테스트 요청이 정기 발송으로 바뀌므로 반드시 거절한다
	if (mode === "test") {
		return { ok: false, error: "test_mode_not_supported" };
	}

	if (
		userId !== undefined &&
		!(typeof userId === "string" && USER_ID_PATTERN.test(userId))
	) {
		return { ok: false, error: "invalid_user_id" };
	}

	if (kind === "resurface") {
		if (
			resurfaceLimit !== undefined &&
			!(Number.isInteger(resurfaceLimit) && (resurfaceLimit as number) >= 1)
		) {
			return { ok: false, error: "invalid_resurface_limit" };
		}

		return {
			ok: true,
			job: {
				kind: "resurface",
				options: {
					resurfaceLimit: resurfaceLimit as number | undefined,
					userId: userId as string | undefined,
				},
			},
		};
	}

	if (resurfaceLimit !== undefined) {
		return { ok: false, error: "resurface_limit_requires_kind" };
	}

	if (
		weekStart !== undefined &&
		!(
			typeof weekStart === "string" &&
			WEEK_START_PATTERN.test(weekStart) &&
			!Number.isNaN(new Date(`${weekStart}T10:00:00+09:00`).getTime())
		)
	) {
		return { ok: false, error: "invalid_week_start" };
	}

	return {
		ok: true,
		job: {
			kind: "report",
			options: {
				weekStart: weekStart as string | undefined,
				userId: userId as string | undefined,
			},
		},
	};
};
