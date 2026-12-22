import { Prisma } from "../generated/prisma/client.js";
import { getPageKey } from "./page-key.js";

/** 클라이언트 입력이 저장할 수 없는 값일 때(주소 형식 오류·바꿀 필드 없음·id 중복). 컨트롤러가 400으로 바꾼다 */
export class InvalidMemoError extends Error {}

/** 메모 내용 열. 새 메모·수정·일괄 저장이 공통으로 받는다 */
const CONTENT_COLUMNS = [
	"title",
	"url",
	"memo",
	"favIconUrl",
	"impression",
	"actionItem",
	"isWish",
	"isStar",
	"isReading",
	"plannedDate",
	"category_id",
	"created_at",
	"updated_at",
] as const;

/** 새 메모에서 받는 열. page_key는 서버가 계산하고 user_id는 토큰의 사용자다 */
export const INSERT_COLUMNS: readonly string[] = CONTENT_COLUMNS;

/** 수정에서 받는 열. 소유자(user_id)와 id는 바꿀 수 없다 */
export const UPDATE_COLUMNS: readonly string[] = [
	...CONTENT_COLUMNS,
	"page_key",
];

/** 일괄 저장에서 받는 열. 삭제 취소처럼 조회한 행을 되돌려 보내므로 id·deleted_at이 더해진다 */
export const UPSERT_COLUMNS: readonly string[] = [
	"id",
	...UPDATE_COLUMNS,
	"deleted_at",
];

/**
 * 허용한 열만 골라 저장할 값 묶음을 만든다. 값이 없는(undefined) 열은 뺀다.
 * @description Postgres 문자열 컬럼은 NUL(U+0000)을 담지 못해 저장 전체가 거절된다(22P05). 인코딩이 깨진 PDF 제목 등에 섞여
 * 오며 보이지 않는 문자라 지워도 같은 내용이다. 원본 클라이언트(`removeNullCharacters`)가 하던 일이다.
 * 열 이름은 SQL 식별자로 들어가므로 이 허용 목록에 있는 것만 통과한다.
 */
export const toPayload = (
	source: object,
	allowed: readonly string[],
): Record<string, unknown> => {
	const payload: Record<string, unknown> = {};

	for (const column of allowed) {
		const value = (source as Record<string, unknown>)[column];

		if (value !== undefined) {
			payload[column] =
				typeof value === "string" ? value.replaceAll("\u0000", "") : value;
		}
	}

	return payload;
};

/** 주소에서 page_key를 계산한다. 주소 형식이 아니면 InvalidMemoError */
export const pageKeyOf = (url: string): string => {
	try {
		return getPageKey(url);
	} catch {
		throw new InvalidMemoError("url이 올바른 주소가 아닙니다");
	}
};

/** 허용 목록을 거친 열 이름을 SQL 식별자로 만든다 */
export const quoteColumn = (column: string) => Prisma.raw(`"${column}"`);

export const columnList = (columns: string[]) =>
	Prisma.join(columns.map(quoteColumn), ", ");

/** `id in (...)`용 bigint 목록. 값은 모두 바인딩 파라미터다 */
export const idList = (ids: number[]) =>
	Prisma.join(
		ids.map((id) => Prisma.sql`${String(id)}::bigint`),
		", ",
	);
