/**
 * Prisma raw 쿼리 오류(P2010)에서 Postgres의 SQLSTATE를 꺼낸다. 그 밖의 오류면 null.
 * @description 드라이버 어댑터는 제약 위반(FK·NOT NULL·UNIQUE)을 `kind`로 분류하고 원래 코드를 `originalCode`에 두며,
 * 그 밖의 오류는 `code`에 둔다. 둘 다 본다.
 */
export const readSqlState = (error: unknown): string | null => {
	const cause = (
		error as {
			meta?: { driverAdapterError?: { cause?: Record<string, unknown> } };
		} | null
	)?.meta?.driverAdapterError?.cause;
	const code = cause?.originalCode ?? cause?.code;

	return typeof code === "string" ? code : null;
};

/**
 * Prisma raw 쿼리 오류에서 Postgres 오류 메시지(`raise exception '...'`의 문구)를 꺼낸다. 없으면 null.
 * @description 제약 위반은 어댑터가 `originalMessage`에 원문을 두고, 그 밖의 오류는 `message`에 둔다.
 * DB 함수가 일부러 정한 짧은 코드 문구(`invalid_cursor` 등)를 구분하는 데만 쓰고, 응답에 그대로 싣지 않는다.
 */
export const readSqlMessage = (error: unknown): string | null => {
	const cause = (
		error as {
			meta?: { driverAdapterError?: { cause?: Record<string, unknown> } };
		} | null
	)?.meta?.driverAdapterError?.cause;
	const message = cause?.originalMessage ?? cause?.message;

	return typeof message === "string" ? message : null;
};
