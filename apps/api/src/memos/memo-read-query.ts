import { parseMemoListQuery } from "./memo-list-query.js";

export type ParseResult<T> =
	| { ok: true; value: T }
	| { ok: false; message: string };

const fail = (message: string): { ok: false; message: string } => ({
	ok: false,
	message,
});

const MAX_URL_LENGTH = 4000;
const OFFSET_LIMIT = 100_000;
export const MAX_CANDIDATE_LIMIT = 500;

const readSingle = (
	raw: Record<string, unknown>,
	name: string,
): string | undefined | Error => {
	const value = raw[name];

	if (value === undefined || value === "") {
		return undefined;
	}

	return typeof value === "string"
		? value
		: new Error(`${name}은(는) 문자열 하나여야 합니다`);
};

/** `url` 쿼리를 읽는다. by-url·same-path가 공통으로 쓰며, 파싱 가능한 URL이 아니면 거절한다(page_key를 못 만든다) */
export const parseUrlQuery = (
	raw: Record<string, unknown>,
): ParseResult<string> => {
	const url = readSingle(raw, "url");

	if (url instanceof Error) {
		return fail(url.message);
	}

	if (!url || url.length > MAX_URL_LENGTH) {
		return fail(`url은 1자 이상 ${MAX_URL_LENGTH}자 이하여야 합니다`);
	}

	try {
		new URL(url);
	} catch {
		return fail("url이 올바른 주소가 아닙니다");
	}

	return { ok: true, value: url };
};

export interface MemoDomainsQuery {
	category?: string;
	isWish?: boolean;
	isStar?: boolean;
	isReading?: boolean;
}

/** 도메인 목록의 탭·카테고리 조건. 목록(`GET /memos`)과 같은 값 검사를 쓴다 */
export const parseDomainsQuery = (
	raw: Record<string, unknown>,
): ParseResult<MemoDomainsQuery> => {
	const { category, isWish, isStar, isReading } = raw;
	const parsed = parseMemoListQuery({ category, isWish, isStar, isReading });

	if (!parsed.ok) {
		return fail(parsed.message);
	}

	return {
		ok: true,
		value: {
			category: parsed.query.category,
			isWish: parsed.query.isWish,
			isStar: parsed.query.isStar,
			isReading: parsed.query.isReading,
		},
	};
};

export interface MemoCandidatesQuery {
	offset: number;
	limit: number;
	/** 원본 URL에 거는 ILIKE 패턴 */
	urlPattern?: string;
}

/** 과거 메모 판정 후보 조회 조건: `offset`(기본 0)·`limit`(필수)·`urlPattern` */
export const parseCandidatesQuery = (
	raw: Record<string, unknown>,
): ParseResult<MemoCandidatesQuery> => {
	const offset = readSingle(raw, "offset");
	const limit = readSingle(raw, "limit");
	const urlPattern = readSingle(raw, "urlPattern");

	for (const value of [offset, limit, urlPattern]) {
		if (value instanceof Error) {
			return fail(value.message);
		}
	}

	const offsetNumber = offset === undefined ? 0 : Number(offset);
	const limitNumber = limit === undefined ? Number.NaN : Number(limit);

	if (
		!Number.isInteger(offsetNumber) ||
		offsetNumber < 0 ||
		offsetNumber > OFFSET_LIMIT
	) {
		return fail(`offset은 0 이상 ${OFFSET_LIMIT} 이하의 정수여야 합니다`);
	}

	if (
		!Number.isInteger(limitNumber) ||
		limitNumber < 1 ||
		limitNumber > MAX_CANDIDATE_LIMIT
	) {
		return fail(`limit은 1 이상 ${MAX_CANDIDATE_LIMIT} 이하의 정수여야 합니다`);
	}

	if (typeof urlPattern === "string" && urlPattern.length > MAX_URL_LENGTH) {
		return fail(`urlPattern은 ${MAX_URL_LENGTH}자 이하여야 합니다`);
	}

	return {
		ok: true,
		value: {
			offset: offsetNumber,
			limit: limitNumber,
			urlPattern: urlPattern as string | undefined,
		},
	};
};

/** 경로의 메모 id. 양의 안전 정수만 받는다 */
export const parseMemoId = (value: string): number | null =>
	/^[1-9]\d{0,14}$/.test(value) ? Number(value) : null;
