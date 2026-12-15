import { describe, expect, it } from "vitest";
import { findMemoStatusPath } from "./memoStatusPaths";

describe("findMemoStatusPath", () => {
	it.each([
		["/ko/memos", "/memos"],
		["/ko/memos/wish", "/memos/wish"],
		["/ko/memos/reading", "/memos/reading"],
		["/ko/memos/star", "/memos/star"],
	])("%s → %s", (pathname, expected) => {
		expect(findMemoStatusPath("ko", pathname)).toBe(expected);
	});

	it("상태 필터 경로가 아니면 undefined", () => {
		expect(findMemoStatusPath("ko", "/ko/highlights")).toBeUndefined();
		expect(findMemoStatusPath("ko", "/ko/memos/trash")).toBeUndefined();
		expect(findMemoStatusPath("en", "/ko/memos")).toBeUndefined();
	});
});
