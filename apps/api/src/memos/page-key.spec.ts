import {
	getDomainFromUrl,
	getLegacyUrlPrefixPattern,
	getPageKey,
	getPathKey,
	toLikePrefixPattern,
} from "./page-key.js";

describe("getPageKey", () => {
	it("fragment와 추적 파라미터를 지우고 나머지 쿼리는 둔다", () => {
		expect(
			getPageKey("https://example.com/a?utm_source=x&id=1&fbclid=z#top"),
		).toBe("https://example.com/a?id=1");
		expect(getPageKey("https://example.com/a?utm_source=x")).toBe(
			"https://example.com/a",
		);
	});

	it("유튜브는 v 파라미터만 남긴다", () => {
		expect(getPageKey("https://www.youtube.com/watch?v=abc&t=10s")).toBe(
			"https://www.youtube.com/watch?v=abc",
		);
	});

	it("URL이 아니면 던진다", () => {
		expect(() => getPageKey("not a url")).toThrow("Invalid URL");
	});
});

describe("getPathKey", () => {
	it("쿼리를 뗀다. 유튜브는 쿼리를 유지한다", () => {
		expect(getPathKey("https://example.com/a?id=1")).toBe(
			"https://example.com/a",
		);
		expect(getPathKey("https://youtube.com/watch?v=abc")).toBe(
			"https://youtube.com/watch?v=abc",
		);
	});
});

describe("LIKE 패턴", () => {
	it("와일드카드를 이스케이프한 접두 패턴을 만든다", () => {
		expect(toLikePrefixPattern("https://a.com/50%_off")).toBe(
			"https://a.com/50\\%\\_off%",
		);
		expect(getLegacyUrlPrefixPattern("https://a.com/p?id=1")).toBe(
			"https://a.com/p%",
		);
	});
});

describe("getDomainFromUrl", () => {
	it("www만 지우고 http(s)가 아니면 null", () => {
		expect(getDomainFromUrl("https://WWW.Example.com/x")).toBe("example.com");
		expect(getDomainFromUrl("https://m.example.com/x")).toBe("m.example.com");
		expect(getDomainFromUrl("chrome://settings")).toBeNull();
		expect(getDomainFromUrl("nope")).toBeNull();
	});
});
