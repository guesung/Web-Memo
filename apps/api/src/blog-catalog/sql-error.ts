/** Prisma의 raw 쿼리 오류(P2010)에서 Postgres가 돌려준 SQLSTATE와 메시지를 꺼낸다. 그 밖의 오류면 null */
export const readPostgresError = (
	error: unknown,
): { code: string; message: string } | null => {
	const cause = (
		error as {
			meta?: { driverAdapterError?: { cause?: Record<string, unknown> } };
		} | null
	)?.meta?.driverAdapterError?.cause;

	if (
		cause?.kind !== "postgres" ||
		typeof cause.code !== "string" ||
		typeof cause.message !== "string"
	) {
		return null;
	}

	return { code: cause.code, message: cause.message };
};
