import { parseHighlightListQuery } from "./highlight-list-query.js";

describe("parseHighlightListQuery", () => {
	it("아무것도 없으면 기본값(20건, 조건 없음)", () => {
		expect(parseHighlightListQuery({})).toEqual({
			ok: true,
			value: {
				cursor: undefined,
				limit: 20,
				searchQuery: undefined,
				color: undefined,
			},
		});
	});

	it("빈 문자열은 조건 없음으로 본다", () => {
		expect(
			parseHighlightListQuery({ searchQuery: "", color: "", limit: "" }),
		).toMatchObject({ ok: true, value: { limit: 20 } });
	});

	it("커서는 시각과 id를 함께 받는다", () => {
		expect(
			parseHighlightListQuery({
				cursorValue: "2026-12-22T12:00:00.123456+00:00",
				cursorId: "7",
				limit: "5",
				color: "blue",
				searchQuery: "abc",
			}),
		).toEqual({
			ok: true,
			value: {
				cursor: { value: "2026-12-22T12:00:00.123456+00:00", id: "7" },
				limit: 5,
				searchQuery: "abc",
				color: "blue",
			},
		});
	});

	it.each([
		[{ cursorValue: "2026-12-22T12:00:00Z" }],
		[{ cursorId: "7" }],
		[{ cursorValue: "yesterday", cursorId: "7" }],
		[{ cursorValue: "2026-12-22T12:00:00Z", cursorId: "0" }],
		[{ cursorValue: "2026-12-22T12:00:00Z", cursorId: "1; drop table x" }],
		[{ limit: "0" }],
		[{ limit: "101" }],
		[{ limit: "abc" }],
		[{ color: "red" }],
		[{ searchQuery: "a".repeat(201) }],
		[{ color: ["blue", "green"] }],
	])("잘못된 쿼리 %j는 거절한다", (raw) => {
		expect(parseHighlightListQuery(raw).ok).toBe(false);
	});
});
