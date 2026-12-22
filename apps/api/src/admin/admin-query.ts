import { BadRequestException } from "@nestjs/common";

type RawQuery = Record<string, unknown>;

/** 쿼리 오류. 응답은 400 `{ error: "invalid_query", message }` */
const invalid = (message: string): never => {
	throw new BadRequestException({ error: "invalid_query", message });
};

const readSingle = (raw: RawQuery, name: string): string | undefined => {
	const value = raw[name];

	if (value === undefined || value === "") {
		return undefined;
	}

	return typeof value === "string"
		? value
		: invalid(`${name}은(는) 문자열 하나여야 합니다`);
};

const readInt = (
	raw: RawQuery,
	name: string,
	min: number,
	max: number,
): number | undefined => {
	const value = readSingle(raw, name);

	if (value === undefined) {
		return undefined;
	}

	const number = /^-?\d+$/.test(value) ? Number(value) : Number.NaN;

	return Number.isSafeInteger(number) && number >= min && number <= max
		? number
		: invalid(`${name}은(는) ${min}~${max} 사이의 정수여야 합니다`);
};

/** `includeAdmin`: `true`/`false`만 받는다. 생략하면 `false`(관리자 본인의 데이터를 뺀다, 원본 기본값) */
export const readIncludeAdmin = (raw: RawQuery): boolean => {
	const value = readSingle(raw, "includeAdmin");

	if (value === undefined || value === "false") {
		return false;
	}

	return value === "true"
		? true
		: invalid("includeAdmin은(는) true 또는 false여야 합니다");
};

/** 사용자 증가 추이의 최대 일수. 원본은 상한이 없지만 날짜마다 행을 만들므로 10년으로 막는다 */
export const MAX_GROWTH_DAYS = 3650;
export const DEFAULT_GROWTH_DAYS = 30;

export const readUserGrowthQuery = (raw: RawQuery) => ({
	daysAgo: readInt(raw, "daysAgo", 0, MAX_GROWTH_DAYS) ?? DEFAULT_GROWTH_DAYS,
	includeAdmin: readIncludeAdmin(raw),
});

export const DEFAULT_GA_DAYS = 90;

/** GA 일별 지표 일수. 범위 보정(1~365)은 원본 함수가 하므로 정수인지만 본다 */
export const readGaDailyMetricsQuery = (raw: RawQuery) => ({
	days: readInt(raw, "days", -1_000_000, 1_000_000) ?? DEFAULT_GA_DAYS,
});

export const DEFAULT_RETENTION_WEEKS = 8;
export const MAX_RETENTION_WEEKS = 520;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 실제로 있는 날짜인가(2026-02-30 같은 값을 DB까지 보내지 않는다) */
const isRealDate = (value: string): boolean => {
	const match = DATE_PATTERN.exec(value);

	if (!match) {
		return false;
	}

	const [year, month, day] = [match[1], match[2], match[3]].map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));

	return (
		date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day
	);
};

/** 주간 리텐션: `weekStart`(YYYY-MM-DD, 필수)와 `weeks`(1~520, 기본 8) */
export const readWeeklyRetentionQuery = (raw: RawQuery) => {
	const weekStart = readSingle(raw, "weekStart");

	if (weekStart === undefined || !isRealDate(weekStart)) {
		invalid("weekStart는 YYYY-MM-DD 형식의 날짜여야 합니다");
	}

	return {
		weekStart: weekStart as string,
		weeks:
			readInt(raw, "weeks", 1, MAX_RETENTION_WEEKS) ?? DEFAULT_RETENTION_WEEKS,
	};
};

const MAX_SEARCH_LENGTH = 200;

const readSearchQuery = (raw: RawQuery): string | null => {
	const value = readSingle(raw, "searchQuery");

	if (value !== undefined && value.length > MAX_SEARCH_LENGTH) {
		invalid(`searchQuery는 ${MAX_SEARCH_LENGTH}자 이하여야 합니다`);
	}

	// 원본 클라이언트는 빈 문자열을 undefined로 바꿔 보낸다(검색 안 함)
	return value ?? null;
};

export const readAdminUsersQuery = (raw: RawQuery) => ({
	searchQuery: readSearchQuery(raw),
});

export const DEFAULT_FEEDBACK_PAGE_SIZE = 25;
const MAX_FEEDBACK_PAGE = 1_000_000;
/** 원본 함수가 100으로 자른다. 같은 상한을 받아 더 큰 값은 거절한다 */
export const MAX_FEEDBACK_PAGE_SIZE = 100;

/** 피드백 목록: `searchQuery`(내용 검색), `page`(1부터), `pageSize`(1~100, 기본 25) */
export const readAdminFeedbacksQuery = (raw: RawQuery) => {
	const page = readInt(raw, "page", 1, MAX_FEEDBACK_PAGE) ?? 1;
	const pageSize =
		readInt(raw, "pageSize", 1, MAX_FEEDBACK_PAGE_SIZE) ??
		DEFAULT_FEEDBACK_PAGE_SIZE;

	return {
		searchQuery: readSearchQuery(raw),
		pageOffset: (page - 1) * pageSize,
		pageLimit: pageSize,
	};
};

/** 경로의 피드백 id(bigint라 양의 정수) */
export const readFeedbackId = (raw: string): number => {
	const id = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;

	return Number.isSafeInteger(id) && id > 0
		? id
		: invalid("피드백 id는 양의 정수여야 합니다");
};
