import { isValidTimestamp } from "../memos/memo-list-query.js";
import type { ParseResult } from "../memos/memo-read-query.js";
import { HIGHLIGHT_COLORS } from "./highlight-write.dto.js";

export const DEFAULT_HIGHLIGHT_LIMIT = 20;
export const MAX_HIGHLIGHT_LIMIT = 100;
const MAX_SEARCH_LENGTH = 200;
const ID_PATTERN = /^[1-9]\d{0,17}$/;
const LIMIT_PATTERN = /^\d{1,4}$/;

/** 다음 페이지를 이어 읽는 위치. (생성 시각, id) 복합 커서라 같은 시각의 행도 중복·누락 없이 이어진다 */
export interface HighlightCursor {
	value: string;
	id: string;
}

export interface HighlightListQuery {
	cursor?: HighlightCursor;
	limit: number;
	searchQuery?: string;
	color?: (typeof HIGHLIGHT_COLORS)[number];
}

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

/**
 * `GET /highlights` 쿼리 문자열을 검사한다. 의미는 클라이언트 `getHighlightsPaginated`와 같다.
 * @description 커서는 `cursorValue`(생성 시각)와 `cursorId`를 함께 보낸다. 빈 문자열은 "조건 없음"이다(원본이 `if (color)`처럼 판정한다).
 * 원본과 달리 알 수 없는 색은 조용히 빈 결과를 내지 않고 거절한다.
 */
export const parseHighlightListQuery = (
	raw: Record<string, unknown>,
): ParseResult<HighlightListQuery> => {
	const texts: Record<string, string | undefined> = {};

	for (const name of [
		"cursorValue",
		"cursorId",
		"limit",
		"searchQuery",
		"color",
	]) {
		const text = readText(raw, name);

		if (text instanceof Error) {
			return { ok: false, message: text.message };
		}

		texts[name] = text;
	}

	let limit = DEFAULT_HIGHLIGHT_LIMIT;

	if (texts.limit !== undefined) {
		limit = LIMIT_PATTERN.test(texts.limit) ? Number(texts.limit) : 0;

		if (limit < 1 || limit > MAX_HIGHLIGHT_LIMIT) {
			return {
				ok: false,
				message: `limit은 1 이상 ${MAX_HIGHLIGHT_LIMIT} 이하의 정수여야 합니다`,
			};
		}
	}

	if (
		texts.color !== undefined &&
		!(HIGHLIGHT_COLORS as readonly string[]).includes(texts.color)
	) {
		return {
			ok: false,
			message: `color는 ${HIGHLIGHT_COLORS.join(", ")} 중 하나여야 합니다`,
		};
	}

	if (
		texts.searchQuery !== undefined &&
		texts.searchQuery.length > MAX_SEARCH_LENGTH
	) {
		return {
			ok: false,
			message: `searchQuery는 ${MAX_SEARCH_LENGTH}자 이하여야 합니다`,
		};
	}

	if ((texts.cursorValue === undefined) !== (texts.cursorId === undefined)) {
		return {
			ok: false,
			message: "cursorValue와 cursorId는 함께 보내야 합니다",
		};
	}

	if (texts.cursorValue !== undefined && texts.cursorId !== undefined) {
		if (!isValidTimestamp(texts.cursorValue)) {
			return { ok: false, message: "cursorValue는 시각 형식이어야 합니다" };
		}

		if (!ID_PATTERN.test(texts.cursorId)) {
			return { ok: false, message: "cursorId는 양의 정수여야 합니다" };
		}
	}

	return {
		ok: true,
		value: {
			cursor:
				texts.cursorValue !== undefined && texts.cursorId !== undefined
					? { value: texts.cursorValue, id: texts.cursorId }
					: undefined,
			limit,
			searchQuery: texts.searchQuery,
			color: texts.color as HighlightListQuery["color"],
		},
	};
};
