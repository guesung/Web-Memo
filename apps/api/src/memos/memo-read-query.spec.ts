import {
	parseCandidatesQuery,
	parseDomainsQuery,
	parseMemoId,
	parseUrlQuery,
} from "./memo-read-query.js";

describe("parseUrlQuery", () => {
	it("주소 형식인 url을 받는다", () => {
		expect(parseUrlQuery({ url: "https://example.com/a?x=1" })).toEqual({
			ok: true,
			value: "https://example.com/a?x=1",
		});
	});

	it.each([
		[{}],
		[{ url: "" }],
		[{ url: "not a url" }],
		[{ url: ["https://a.com", "https://b.com"] }],
		[{ url: `https://a.com/${"x".repeat(4000)}` }],
	])("%j는 거절한다", (query) => {
		expect(parseUrlQuery(query).ok).toBe(false);
	});
});

describe("parseDomainsQuery", () => {
	it("탭·카테고리 조건만 받고 값은 목록 쿼리와 같은 검사를 한다", () => {
		expect(
			parseDomainsQuery({
				category: "work",
				isWish: "true",
				sortBy: "title",
				limit: "9999",
			}),
		).toEqual({
			ok: true,
			value: {
				category: "work",
				isWish: true,
				isStar: undefined,
				isReading: undefined,
			},
		});
		expect(parseDomainsQuery({ isStar: "maybe" }).ok).toBe(false);
	});
});

describe("parseCandidatesQuery", () => {
	it("offset 기본 0, limit 필수, urlPattern 선택", () => {
		expect(parseCandidatesQuery({ limit: "200" })).toEqual({
			ok: true,
			value: { offset: 0, limit: 200, urlPattern: undefined },
		});
		expect(
			parseCandidatesQuery({
				offset: "10",
				limit: "50",
				urlPattern: "%a.com/p%",
			}),
		).toEqual({
			ok: true,
			value: { offset: 10, limit: 50, urlPattern: "%a.com/p%" },
		});
	});

	it.each([
		[{}],
		[{ limit: "0" }],
		[{ limit: "501" }],
		[{ limit: "1.5" }],
		[{ limit: "5", offset: "-1" }],
		[{ limit: "5", offset: "100001" }],
		[{ limit: "5", urlPattern: ["a", "b"] }],
	])("%j는 거절한다", (query) => {
		expect(parseCandidatesQuery(query).ok).toBe(false);
	});
});

describe("parseMemoId", () => {
	it("양의 안전 정수만 받는다", () => {
		expect(parseMemoId("42")).toBe(42);
		expect(parseMemoId("0")).toBeNull();
		expect(parseMemoId("-1")).toBeNull();
		expect(parseMemoId("1e3")).toBeNull();
		expect(parseMemoId("12345678901234567890")).toBeNull();
	});
});
