import { describe, expect, it } from "vitest";
import { isMemoLimitError, MemoLimitError, toMemoSaveError } from "./memoLimit";

describe("메모 한도 오류", () => {
	it("SQLSTATE PT402나 MEMO_LIMIT 메시지를 한도 거절로 본다", () => {
		expect(isMemoLimitError({ code: "PT402", message: "x" })).toBe(true);
		expect(isMemoLimitError({ code: "P0001", message: "MEMO_LIMIT" })).toBe(
			true,
		);
		expect(isMemoLimitError(new MemoLimitError())).toBe(true);
	});

	it("다른 오류는 한도 거절로 보지 않는다", () => {
		expect(isMemoLimitError({ code: "42501", message: "rls" })).toBe(false);
		expect(isMemoLimitError(new Error("network"))).toBe(false);
		expect(isMemoLimitError(null)).toBe(false);
	});

	it("한도 거절만 MemoLimitError로 바꾸고 원인을 남긴다", () => {
		const raw = { code: "PT402", message: "MEMO_LIMIT" };
		const converted = toMemoSaveError(raw);
		expect(converted).toBeInstanceOf(MemoLimitError);
		expect((converted as MemoLimitError).cause).toBe(raw);
		const other = new Error("network");
		expect(toMemoSaveError(other)).toBe(other);
	});
});
