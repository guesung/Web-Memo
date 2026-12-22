/** 목록 정렬 기준. 클라이언트(packages/shared MemoSortBy)가 허용하는 것과 같다 */
export const MEMO_SORT_KEYS = ["updated_at", "created_at", "title"] as const;
export type MemoSortKey = (typeof MEMO_SORT_KEYS)[number];

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

/**
 * 다음 페이지를 이어 읽는 위치.
 * - `{ kind: "value" }`: 문자열 커서. 정렬 값만으로 자른다(제목 정렬이 쓴다)
 * - `{ kind: "composite" }`: 정렬 값과 id의 복합 커서. 값이 null이면 정렬 값이 비어 있는 구간을 이어 읽는다
 */
export type MemoCursor =
	| { kind: "value"; value: string }
	| { kind: "composite"; value: string | null; id: string };

export interface MemoListQuery {
	cursor?: MemoCursor;
	limit: number;
	category?: string;
	isWish?: boolean;
	isStar?: boolean;
	isReading?: boolean;
	searchQuery?: string;
	/** 소문자·`www.` 제거를 마친 도메인 */
	domain?: string;
	sortBy: MemoSortKey;
	withCount: boolean;
}

export type ParsedMemoListQuery =
	| { ok: true; query: MemoListQuery }
	| { ok: false; message: string };

const DOMAIN_PATTERN = /^[a-z0-9.-]+$/;
const ID_PATTERN = /^[1-9]\d{0,17}$/;
const LIMIT_PATTERN = /^\d{1,4}$/;
const TIMESTAMP_PATTERN =
	/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?)?(Z|[+-]\d{2}(:?\d{2})?)?$/;

const fail = (message: string): ParsedMemoListQuery => ({
	ok: false,
	message,
});

/** 같은 이름이 두 번 오거나(`?a=1&a=2`) 객체(`a[b]=1`)로 오면 모호하므로 거절한다. 빈 문자열은 "없음"이다 */
const readText = (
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

const readBoolean = (
	raw: Record<string, unknown>,
	name: string,
): boolean | undefined | Error => {
	const text = readText(raw, name);

	if (text === undefined || text instanceof Error) {
		return text;
	}

	if (text === "true") return true;
	if (text === "false") return false;

	return new Error(`${name}은(는) true 또는 false여야 합니다`);
};

export const isValidTimestamp = (value: string) =>
	TIMESTAMP_PATTERN.test(value) && !Number.isNaN(Date.parse(value));

/**
 * `GET /memos` 쿼리 문자열을 검사하고 타입이 있는 조건으로 바꾼다.
 * @description 의미는 클라이언트 `MemoService.getMemosPaginated`와 같다. 빈 문자열은 "조건 없음"으로 본다
 * (원본이 `if (category)`처럼 참/거짓으로 판정한다). 도메인은 `parseDomainFilter`와 같은 정규화를 하되,
 * 허용하지 않는 문자가 있으면 조용히 필터를 빼지 않고 거절한다(필터가 풀린 채 전체가 나가는 것을 막는다).
 */
export const parseMemoListQuery = (
	raw: Record<string, unknown>,
): ParsedMemoListQuery => {
	const texts: Record<string, string | undefined> = {};

	for (const name of [
		"cursor",
		"cursorValue",
		"cursorId",
		"limit",
		"category",
		"searchQuery",
		"domain",
		"sortBy",
	]) {
		const text = readText(raw, name);

		if (text instanceof Error) {
			return fail(text.message);
		}

		texts[name] = text;
	}

	const booleans: Record<string, boolean | undefined> = {};

	for (const name of ["isWish", "isStar", "isReading", "withCount"]) {
		const value = readBoolean(raw, name);

		if (value instanceof Error) {
			return fail(value.message);
		}

		booleans[name] = value;
	}

	const sortBy = (texts.sortBy ?? "updated_at") as MemoSortKey;

	if (!MEMO_SORT_KEYS.includes(sortBy)) {
		return fail(`sortBy는 ${MEMO_SORT_KEYS.join(", ")} 중 하나여야 합니다`);
	}

	let limit = DEFAULT_LIMIT;

	if (texts.limit !== undefined) {
		limit = LIMIT_PATTERN.test(texts.limit) ? Number(texts.limit) : 0;

		if (limit < 1 || limit > MAX_LIMIT) {
			return fail(`limit은 1 이상 ${MAX_LIMIT} 이하의 정수여야 합니다`);
		}
	}

	let domain: string | undefined;

	if (texts.domain !== undefined) {
		domain = texts.domain
			.trim()
			.toLowerCase()
			.replace(/^www\./, "");

		if (!DOMAIN_PATTERN.test(domain)) {
			return fail("domain은 영문·숫자·.·- 로만 이뤄져야 합니다");
		}
	}

	const cursor = parseCursor(texts, sortBy);

	if (typeof cursor === "string") {
		return fail(cursor);
	}

	return {
		ok: true,
		query: {
			cursor,
			limit,
			category: texts.category,
			isWish: booleans.isWish,
			isStar: booleans.isStar,
			isReading: booleans.isReading,
			searchQuery: texts.searchQuery,
			domain,
			sortBy,
			withCount: booleans.withCount ?? true,
		},
	};
};

/**
 * 커서 표현은 둘 중 하나다.
 * - `cursor=<값>`: 문자열 커서
 * - `cursorId=<id>`(+ `cursorValue=<값>`): 복합 커서. cursorValue를 빼면 정렬 값이 null인 구간이다
 */
const parseCursor = (
	texts: Record<string, string | undefined>,
	sortBy: MemoSortKey,
): MemoCursor | undefined | string => {
	const { cursor, cursorValue, cursorId } = texts;

	if (
		cursor !== undefined &&
		(cursorValue !== undefined || cursorId !== undefined)
	) {
		return "cursor와 cursorValue·cursorId는 함께 쓸 수 없습니다";
	}

	if (cursor !== undefined) {
		return sortBy !== "title" && !isValidTimestamp(cursor)
			? "cursor는 시각 형식이어야 합니다"
			: { kind: "value", value: cursor };
	}

	if (cursorId === undefined) {
		return cursorValue === undefined
			? undefined
			: "cursorValue는 cursorId와 함께 보내야 합니다";
	}

	if (!ID_PATTERN.test(cursorId)) {
		return "cursorId는 양의 정수여야 합니다";
	}

	if (
		cursorValue !== undefined &&
		sortBy !== "title" &&
		!isValidTimestamp(cursorValue)
	) {
		return "cursorValue는 시각 형식이어야 합니다";
	}

	return { kind: "composite", value: cursorValue ?? null, id: cursorId };
};
