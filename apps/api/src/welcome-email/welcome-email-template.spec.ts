import {
	buildWelcomeEmailHtml,
	buildWelcomeEmailSubject,
	escapeHtml,
	normalizeRecipientName,
} from "./welcome-email-template.js";

describe("normalizeRecipientName", () => {
	it.each([null, undefined, "", "  ", "\n\t"])(
		"이름이 없거나 공백뿐이면 null (%s)",
		(name) => {
			expect(normalizeRecipientName(name)).toBeNull();
		},
	);

	it("줄바꿈·연속 공백을 한 칸으로 펴고 앞뒤를 자른다", () => {
		expect(normalizeRecipientName("  <규성>\n\t& '친구'  ")).toBe(
			"<규성> & '친구'",
		);
	});
});

describe("buildWelcomeEmailSubject", () => {
	it("이름이 있으면 호칭을 붙인다", () => {
		expect(buildWelcomeEmailSubject("규성")).toBe(
			"규성님, 웹 메모에 오신 걸 환영해요",
		);
	});

	it("이름이 없으면 호칭을 통째로 뺀다", () => {
		expect(buildWelcomeEmailSubject(null)).toBe("웹 메모에 오신 걸 환영해요");
	});
});

describe("buildWelcomeEmailHtml", () => {
	it("이름을 이스케이프해 넣는다", () => {
		const html = buildWelcomeEmailHtml("<규성> & '친구'");

		expect(html).toContain("안녕하세요, &lt;규성&gt; &amp; &#39;친구&#39;님.");
		expect(html).not.toContain("<규성>");
	});

	it("이름이 없으면 일반 인사를 쓴다", () => {
		expect(buildWelcomeEmailHtml(null)).toContain("<p>안녕하세요.</p>");
	});

	it("확장 설치·웹 메모 목록 링크를 담는다", () => {
		const html = buildWelcomeEmailHtml(null);

		expect(html).toContain("https://webmemo.xyz/memos");
		expect(html).toContain(
			"https://chromewebstore.google.com/detail/web-memo/eaiojpmgklfngpjddhoalgcpkepgkclh",
		);
	});
});

describe("escapeHtml", () => {
	it("HTML 특수문자 다섯 가지를 바꾼다", () => {
		expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
	});
});
