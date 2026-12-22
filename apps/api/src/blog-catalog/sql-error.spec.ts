import { readPostgresError } from "./sql-error.js";

const rawQueryError = (cause: object) => ({
	code: "P2010",
	meta: { driverAdapterError: { name: "DriverAdapterError", cause } },
});

describe("readPostgresError", () => {
	it("Prisma가 감싼 Postgres 오류의 SQLSTATE와 메시지를 꺼낸다", () => {
		expect(
			readPostgresError(
				rawQueryError({
					kind: "postgres",
					code: "PT409",
					message: "stale_lease",
				}),
			),
		).toEqual({ code: "PT409", message: "stale_lease" });
	});

	it.each([
		new Error("connection refused"),
		null,
		undefined,
		{ meta: {} },
		rawQueryError({ kind: "ConnectionClosed" }),
		rawQueryError({ kind: "postgres", code: 22023 }),
	])("Postgres 오류가 아니면 null (%#)", (error) => {
		expect(readPostgresError(error)).toBeNull();
	});
});
