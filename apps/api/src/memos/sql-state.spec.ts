import { readSqlState } from "./sql-state.js";

const withCause = (cause: Record<string, unknown>) => ({
	meta: { driverAdapterError: { cause } },
});

describe("readSqlState", () => {
	it("제약 위반은 originalCode, 그 밖의 오류는 code에서 읽는다", () => {
		expect(
			readSqlState(
				withCause({
					kind: "ForeignKeyConstraintViolation",
					originalCode: "23503",
				}),
			),
		).toBe("23503");
		expect(readSqlState(withCause({ kind: "postgres", code: "22P05" }))).toBe(
			"22P05",
		);
	});

	it("Prisma raw 오류가 아니면 null", () => {
		expect(readSqlState(new Error("boom"))).toBeNull();
		expect(readSqlState(null)).toBeNull();
	});
});
