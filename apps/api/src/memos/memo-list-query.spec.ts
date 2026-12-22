import {
	DEFAULT_LIMIT,
	MAX_LIMIT,
	parseMemoListQuery,
} from "./memo-list-query.js";

const parse = (raw: Record<string, unknown>) => parseMemoListQuery(raw);
const ok = (raw: Record<string, unknown>) => {
	const result = parse(raw);

	if (!result.ok) {
		throw new Error(`통과해야 하는 쿼리가 거절됨: ${result.message}`);
	}

	return result.query;
};

describe("parseMemoListQuery", () => {
	it("아무것도 없으면 기본값(updated_at, 20개, 개수 포함)을 쓴다", () => {
		expect(ok({})).toEqual({
			cursor: undefined,
			limit: DEFAULT_LIMIT,
			category: undefined,
			isWish: undefined,
			isStar: undefined,
			isReading: undefined,
			searchQuery: undefined,
			domain: undefined,
			sortBy: "updated_at",
			withCount: true,
		});
	});

	it("필터와 불리언을 읽는다", () => {
		const query = ok({
			category: "work",
			isWish: "false",
			isStar: "true",
			isReading: "true",
			searchQuery: "react",
			withCount: "false",
			sortBy: "created_at",
			limit: "50",
		});

		expect(query).toMatchObject({
			category: "work",
			isWish: false,
			isStar: true,
			isReading: true,
			searchQuery: "react",
			withCount: false,
			sortBy: "created_at",
			limit: 50,
		});
	});

	it("빈 문자열은 조건 없음으로 본다(원본의 참/거짓 판정과 같다)", () => {
		expect(
			ok({ category: "", searchQuery: "", domain: "", cursor: "", isWish: "" }),
		).toMatchObject({
			category: undefined,
			searchQuery: undefined,
			domain: undefined,
			cursor: undefined,
			isWish: undefined,
		});
	});

	it.each([
		[{ limit: "0" }],
		[{ limit: String(MAX_LIMIT + 1) }],
		[{ limit: "-1" }],
		[{ limit: "1.5" }],
		[{ limit: "abc" }],
		[{ sortBy: "id" }],
		[{ sortBy: "updated_at; drop table memo" }],
		[{ isWish: "yes" }],
		[{ isStar: "1" }],
		[{ withCount: "no" }],
		[{ category: ["a", "b"] }],
		[{ searchQuery: { $ne: "x" } }],
		[{ domain: "exa mple.com" }],
		[{ domain: "example.com/path" }],
		[{ domain: "evil.com' or 1=1" }],
	])("잘못된 쿼리 %j는 거절한다", (raw) => {
		expect(parse(raw)).toMatchObject({ ok: false });
	});

	it("limit 상한(100)은 허용한다", () => {
		expect(ok({ limit: String(MAX_LIMIT) }).limit).toBe(MAX_LIMIT);
	});

	it("도메인은 소문자로 바꾸고 앞의 www.를 지운다", () => {
		expect(ok({ domain: " WWW.Example.COM " }).domain).toBe("example.com");
	});

	describe("커서", () => {
		it("cursor 하나는 문자열 커서다(제목 정렬)", () => {
			expect(ok({ sortBy: "title", cursor: "Beta" }).cursor).toEqual({
				kind: "value",
				value: "Beta",
			});
		});

		it("날짜 정렬의 문자열 커서는 시각 형식이어야 한다", () => {
			expect(ok({ cursor: "2026-11-22T10:00:00.123456+00:00" }).cursor).toEqual(
				{
					kind: "value",
					value: "2026-11-22T10:00:00.123456+00:00",
				},
			);
			expect(parse({ cursor: "yesterday" })).toMatchObject({ ok: false });
			expect(parse({ cursor: "2026-13-45T00:00:00Z" })).toMatchObject({
				ok: false,
			});
		});

		it("cursorValue + cursorId는 복합 커서다", () => {
			expect(
				ok({ cursorValue: "2026-11-22T10:00:00.123456+00:00", cursorId: "42" })
					.cursor,
			).toEqual({
				kind: "composite",
				value: "2026-11-22T10:00:00.123456+00:00",
				id: "42",
			});
		});

		it("cursorValue 없이 cursorId만 있으면 정렬 값이 null인 구간이다", () => {
			expect(ok({ cursorId: "42" }).cursor).toEqual({
				kind: "composite",
				value: null,
				id: "42",
			});
		});

		it.each([
			[{ cursor: "2026-11-22T10:00:00Z", cursorId: "1" }],
			[{ cursor: "2026-11-22T10:00:00Z", cursorValue: "2026-11-22T10:00:00Z" }],
			[{ cursorValue: "2026-11-22T10:00:00Z" }],
			[{ cursorId: "0" }],
			[{ cursorId: "abc" }],
			[{ cursorId: "1; drop table memo" }],
			[{ cursorValue: "not-a-date", cursorId: "1" }],
		])("잘못된 커서 %j는 거절한다", (raw) => {
			expect(parse(raw)).toMatchObject({ ok: false });
		});
	});
});
