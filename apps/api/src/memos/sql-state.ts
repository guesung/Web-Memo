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
