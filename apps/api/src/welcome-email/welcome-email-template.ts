const CHROME_WEB_STORE_URL =
	"https://chromewebstore.google.com/detail/web-memo/eaiojpmgklfngpjddhoalgcpkepgkclh";
const MEMOS_URL = "https://webmemo.xyz/memos";

/**
 * 사용자 입력을 HTML에 넣을 수 있게 이스케이프한다
 * @description 이름은 사용자가 OAuth 제공자에 직접 정한 값이라 태그가 섞일 수 있다
 */
export const escapeHtml = (value: string) =>
	value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");

/**
 * 받는 사람 이름을 정리한다. 없거나 공백뿐이면 null
 * @description 제목 헤더에 줄바꿈이 섞이면 메일이 깨지므로 연속 공백(줄바꿈 포함)을 한 칸으로 편다.
 */
export const normalizeRecipientName = (name: string | null | undefined) =>
	name?.replace(/\s+/g, " ").trim() || null;

/**
 * 가입 안내 메일 제목을 만든다
 * @description 이름이 없으면 "님"만 남지 않도록 호칭을 통째로 뺀다
 */
export const buildWelcomeEmailSubject = (name: string | null) => {
	if (!name) {
		return "웹 메모에 오신 걸 환영해요";
	}

	return `${name}님, 웹 메모에 오신 걸 환영해요`;
};

/**
 * 가입 안내 메일 본문을 만든다
 * @description
 * 확장으로 읽으며 메모하기 · 하이라이트 · 웹에서 모아 보기를 한 번씩 짚는 1회성 안내다.
 * 메일 클라이언트마다 CSS 지원이 제각각이라 템플릿 엔진 없이 인라인 스타일만 쓴다.
 */
export const buildWelcomeEmailHtml = (name: string | null) => {
	const greeting = name ? `안녕하세요, ${escapeHtml(name)}님.` : "안녕하세요.";
	const sectionTitleStyle = "margin:24px 0 4px;font-weight:600;";
	const sectionBodyStyle = "margin:0;";

	return [
		"<div style=\"font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',sans-serif;font-size:15px;line-height:1.7;color:#111;\">",
		`<p>${greeting}</p>`,
		"<p>웹 메모에 가입해 주셔서 고마워요. 이렇게 쓰시면 돼요.</p>",
		`<p style="${sectionTitleStyle}">1. 읽으면서 바로 메모하기</p>`,
		`<p style="${sectionBodyStyle}">아티클을 읽거나 유튜브를 보다가 그 자리에서 메모를 남길 수 있어요.<br>크롬 확장을 설치한 뒤, Windows는 Alt + S, macOS는 Option + S로 열어요.<br>확장 설치: <a href="${CHROME_WEB_STORE_URL}">크롬 웹스토어</a></p>`,
		`<p style="${sectionTitleStyle}">2. 하이라이트 남기기</p>`,
		`<p style="${sectionBodyStyle}">다시 보고 싶은 문장을 드래그하면 나오는 버튼으로 하이라이트를 남길 수 있어요.</p>`,
		`<p style="margin-top:24px;">남긴 메모와 하이라이트는 웹에서 모아 볼 수 있어요: <a href="${MEMOS_URL}">${MEMOS_URL}</a></p>`,
		"<p>쓰시다가 불편한 점이 있으면 이 메일에 답장해 주세요. 제가 직접 읽어요.</p>",
		"<p>웹 메모를 만드는 박규성 드림</p>",
		"</div>",
	].join("");
};
