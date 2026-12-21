import { describe, expect, it } from "vitest";
import {
	getDomainFromUrl,
	getDomainUrlPattern,
	getLegacyUrlPrefixPattern,
	getPageKey,
	getPathKey,
	normalizeUrl,
	parseDomainFilter,
	toLikePrefixPattern,
	toLooseUrlKey,
} from "./Url";

describe("toLikePrefixPattern", () => {
	it("LIKE 특수문자를 이스케이프하고 끝에 %를 붙인다", () => {
		expect(toLikePrefixPattern("https://a.com/x_y%z\\")).toBe(
			"https://a.com/x\\_y\\%z\\\\%",
		);
	});
});

describe("getLegacyUrlPrefixPattern", () => {
	it("페이지 키의 쿼리 앞까지를 접두 패턴으로 쓴다", () => {
		expect(getLegacyUrlPrefixPattern("https://a.com/post?id=1")).toBe(
			"https://a.com/post%",
		);
	});

	it("쿼리가 없으면 페이지 키 전체가 접두다", () => {
		expect(getLegacyUrlPrefixPattern("https://a.com/post")).toBe(
			"https://a.com/post%",
		);
	});
});

describe("getPageKey", () => {
	it.each([
		[
			"https://example.com/article?utm_source=newsletter&id=42&gclid=abc",
			"https://example.com/article?id=42",
		],
		[
			"https://example.com/article?ID=42&fbclid=abc&ID=43",
			"https://example.com/article?ID=42&ID=43",
		],
		[
			"https://example.com/article?UTM_Campaign=fall&msclkid=abc",
			"https://example.com/article",
		],
		[
			"https://example.com/article?source=feed&ref=home&page=2",
			"https://example.com/article?source=feed&ref=home&page=2",
		],
		[
			"https://example.com/article?utm%5Fsource=feed&id=42",
			"https://example.com/article?utm%5Fsource=feed&id=42",
		],
		[
			"https://example.com/article?utm_source=&id=42#section",
			"https://example.com/article?id=42",
		],
		[
			"https://www.youtube.com/watch?v=abc&utm_source=newsletter&t=30",
			"https://www.youtube.com/watch?v=abc",
		],
		["https://example.com", "https://example.com/"],
		["https://EXAMPLE.com:443/a", "https://example.com/a"],
		["https://user:pass@EXAMPLE.com/a", "https://example.com/a"],
		["ftp://EXAMPLE.com:21/a", "ftp://example.com/a"],
		["https://example.com/a/../b", "https://example.com/b"],
		["https://example.com/a/%2E%2E/b", "https://example.com/b"],
		["https://example.com/a/..", "https://example.com/"],
		["https://example.com/한글", "https://example.com/%ED%95%9C%EA%B8%80"],
		["https://사용자.한국/a", "https://xn--vf4bo3i2ta.xn--3e0b707e/a"],
		["https://example.com/?q=it's", "https://example.com/?q=it%27s"],
		[
			"https://www.youtube.com/watch?v=a%62c&t=10",
			"https://www.youtube.com/watch?v=abc",
		],
		[
			"https://www.youtube.com/shorts/abc",
			"https://www.youtube.com/shorts/abc?v=null",
		],
		["https://www.youtube.com/watch?v", "https://www.youtube.com/watch?v="],
		["memo://local/123", "null/123"],
		["chrome://settings", "null"],
		["chrome://settings/privacy", "null/privacy"],
		["file:///Users/home/a.pdf", "null/Users/home/a.pdf"],
		["about:blank", "nullblank"],
	])("uses the same page key for %s", (url, expectedPageKey) => {
		expect(getPageKey(url)).toBe(expectedPageKey);
	});

	it("keeps distinct content parameters separate", () => {
		expect(getPageKey("https://example.com/article?id=1")).not.toBe(
			getPageKey("https://example.com/article?id=2"),
		);
	});

	it("does not change the saved URL representation", () => {
		const url = "https://example.com/article?id=42&utm_source=newsletter";
		expect(normalizeUrl(url)).toBe(url);
		expect(getPageKey(url)).toBe("https://example.com/article?id=42");
	});

	it("rejects invalid URLs", () => {
		expect(() => getPageKey("not a URL")).toThrow("Invalid URL");
	});

	it("YouTube 서브도메인도 영상 ID(v)만 남긴다", () => {
		expect(normalizeUrl("https://m.youtube.com/watch?v=abc&t=10")).toBe(
			"https://m.youtube.com/watch?v=abc",
		);
	});
});

describe("getPathKey", () => {
	it("쿼리만 다른 URL은 같은 경로 키를 가진다", () => {
		expect(
			getPathKey("https://toss.tech/article/harness-for-team-productivity?da"),
		).toBe(
			getPathKey("https://toss.tech/article/harness-for-team-productivity?d"),
		);
		expect(getPathKey("https://example.com/article?id=1&utm_source=x")).toBe(
			"https://example.com/article",
		);
	});

	it("경로가 다르면 다른 경로 키를 가진다", () => {
		expect(getPathKey("https://example.com/a?x=1")).not.toBe(
			getPathKey("https://example.com/ab?x=1"),
		);
	});

	it("YouTube는 영상 ID(v)를 경로 키에 남긴다", () => {
		expect(getPathKey("https://www.youtube.com/watch?v=abc&t=10")).toBe(
			"https://www.youtube.com/watch?v=abc",
		);
		expect(getPathKey("https://www.youtube.com/watch?v=abc")).not.toBe(
			getPathKey("https://www.youtube.com/watch?v=def"),
		);
	});

	it("YouTube 서브도메인도 영상 ID(v)를 경로 키에 남긴다", () => {
		expect(getPathKey("https://m.youtube.com/watch?v=abc&t=10")).toBe(
			"https://m.youtube.com/watch?v=abc",
		);
	});

	it("쿼리가 없는 URL은 페이지 키를 자르지 않고 그대로 쓴다", () => {
		expect(getPathKey("https://example.com/post/1")).toBe(
			"https://example.com/post/1",
		);
	});
});

describe("toLooseUrlKey", () => {
	const BASE_KEY = "example.com/post/1";

	it.each([
		"https://example.com/post/1",
		"https://www.example.com/post/1",
		"https://m.example.com/post/1",
		"https://example.com/post/1/",
		"https://example.com/post/1#section",
		"https://example.com/post/1?utm_source=x&utm_medium=y",
		"https://example.com/post/1?fbclid=abc",
		"https://example.com/post/1?gclid=abc",
		"https://example.com/post/1?ref=home",
		"https://example.com/post/1?si=share",
		"http://example.com/post/1",
	])("%s 를 같은 키로 만든다", (url) => {
		expect(toLooseUrlKey(url)).toBe(BASE_KEY);
	});

	it("추적 파라미터가 아닌 쿼리는 남기고 순서를 맞춘다", () => {
		expect(toLooseUrlKey("https://example.com/list?page=2&sort=new")).toBe(
			toLooseUrlKey("https://example.com/list?sort=new&page=2&utm_source=x"),
		);
		expect(toLooseUrlKey("https://example.com/list?page=2")).not.toBe(
			toLooseUrlKey("https://example.com/list?page=3"),
		);
	});

	it("youtu.be 단축 주소와 m.youtube.com을 youtube.com/watch 키로 맞춘다", () => {
		const expected = "youtube.com/watch?v=abc123";

		expect(toLooseUrlKey("https://youtu.be/abc123?si=xyz")).toBe(expected);
		expect(toLooseUrlKey("https://m.youtube.com/watch?v=abc123&t=30")).toBe(
			expected,
		);
		expect(toLooseUrlKey("https://www.youtube.com/watch?v=abc123")).toBe(
			expected,
		);
	});

	it("youtube.com의 /watch만 영상 키로 바꾸고 다른 경로·다른 사이트의 /watch는 그대로 둔다", () => {
		expect(toLooseUrlKey("https://www.youtube.com/shorts/abc")).toBe(
			"youtube.com/shorts/abc",
		);
		expect(toLooseUrlKey("https://example.com/watch?v=1")).toBe(
			"example.com/watch?v=1",
		);
	});

	it("경로가 다르면 다른 키다", () => {
		expect(toLooseUrlKey("https://example.com/post/2")).not.toBe(BASE_KEY);
	});

	it("파싱할 수 없는 URL이면 null을 돌려준다", () => {
		expect(toLooseUrlKey("not a url")).toBeNull();
	});
});

describe("getDomainFromUrl", () => {
	it.each([
		["https://www.example.com/a?b=1", "example.com"],
		["http://Example.COM:8080/a", "example.com"],
		["https://m.youtube.com/watch?v=1", "m.youtube.com"],
		["https://blog.naver.com/user", "blog.naver.com"],
	])("%s는 %s로 바꾼다", (url, domain) => {
		expect(getDomainFromUrl(url)).toBe(domain);
	});

	it.each(["chrome://extensions", "file:///a/b.html", "not a url", ""])(
		"%s는 도메인이 없다",
		(url) => {
			expect(getDomainFromUrl(url)).toBeNull();
		},
	);
});

describe("parseDomainFilter", () => {
	it.each([
		["YouTube.com", "youtube.com"],
		["www.example.com", "example.com"],
		[" velog.io ", "velog.io"],
		["xn--e1afmkfd.xn--p1ai", "xn--e1afmkfd.xn--p1ai"],
	])("%s는 %s로 바꾼다", (value, domain) => {
		expect(parseDomainFilter(value)).toBe(domain);
	});

	it.each(["you tube!", "(x)", "a/b", "a.*|b", "", null, undefined])(
		"%s는 없는 값으로 본다",
		(value) => {
			expect(parseDomainFilter(value)).toBeUndefined();
		},
	);
});

describe("getDomainUrlPattern", () => {
	const isMatched = (domain: string, url: string) =>
		new RegExp(getDomainUrlPattern(domain), "i").test(url);

	it("www.와 경로·포트·쿼리·해시가 있는 주소를 같은 도메인으로 잡는다", () => {
		for (const url of [
			"https://youtube.com",
			"https://youtube.com/watch?v=1",
			"http://www.youtube.com/",
			"https://YouTube.com:8080/a",
			"https://youtube.com?x=1",
			"https://youtube.com#top",
		]) {
			expect(isMatched("youtube.com", url)).toBe(true);
		}
	});

	it("m.·서브도메인과 도메인을 이어 붙인 다른 주소는 잡지 않는다", () => {
		for (const url of [
			"https://m.youtube.com/watch?v=1",
			"https://notyoutube.com/",
			"https://youtube.com.evil.com/",
			"https://evil.com/?u=https://youtube.com/",
			"https://youtubexcom/",
		]) {
			expect(isMatched("youtube.com", url)).toBe(false);
		}
	});

	it("도메인의 점은 임의 문자가 아니라 점 그대로 비교한다", () => {
		expect(isMatched("a.b", "https://axb/")).toBe(false);
		expect(isMatched("a.b", "https://a.b/")).toBe(true);
	});
});
