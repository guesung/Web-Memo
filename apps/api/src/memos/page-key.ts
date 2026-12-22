/**
 * 메모 페이지 식별값(page_key) 계산. packages/shared/src/utils/Url.ts의 같은 이름 함수를 옮겨 온 것이다
 * (API는 워크스페이스 패키지를 import하지 않아 복사한다. 그쪽 규칙이 바뀌면 함께 고친다 — 저장된 page_key와 어긋나면 같은 페이지의 메모를 못 찾는다).
 */
const URL_NORMALIZERS: Record<string, (url: URL) => string> = {
	"youtube.com": (url) => {
		const videoId = url.searchParams.get("v");

		return `${url.origin}${url.pathname}?v=${videoId}`;
	},
};

/** URL의 저장 형식을 유지하면서 fragment를 제거한다. 파싱할 수 없으면 던진다 */
export const normalizeUrl = (url: string): string => {
	try {
		const urlObj = new URL(url);
		const domain = urlObj.hostname.replace(/^www\./, "");

		for (const [key, normalizer] of Object.entries(URL_NORMALIZERS)) {
			if (domain === key || domain.endsWith(`.${key}`)) {
				return normalizer(urlObj);
			}
		}

		return `${urlObj.origin}${urlObj.pathname}${urlObj.search}`;
	} catch {
		throw new Error(`Invalid URL: ${url}`);
	}
};

/** 메모 조회에 쓰는 페이지 식별값. 추적 파라미터를 뺀다 */
export const getPageKey = (url: string): string => {
	const normalizedUrl = normalizeUrl(url);
	const queryStartIndex = normalizedUrl.indexOf("?");

	if (queryStartIndex === -1) {
		return normalizedUrl;
	}

	const urlWithoutQuery = normalizedUrl.slice(0, queryStartIndex);
	const query = normalizedUrl.slice(queryStartIndex + 1);
	const meaningfulParameters = query.split("&").filter((parameter) => {
		const parameterName = parameter.split("=", 1)[0];

		return !(
			/^utm_/i.test(parameterName) ||
			/^(gclid|fbclid|msclkid)$/i.test(parameterName)
		);
	});

	if (meaningfulParameters.length === 0) {
		return urlWithoutQuery;
	}

	return `${urlWithoutQuery}?${meaningfulParameters.join("&")}`;
};

/** 쿼리만 다른 주소를 한 경로로 묶는 키. 쿼리가 의미를 가지는 도메인(예: youtube)은 page_key 그대로다 */
export const getPathKey = (url: string): string => {
	const pageKey = getPageKey(url);
	const domain = new URL(pageKey).hostname.replace(/^www\./, "");
	const hasCustomNormalizer = Object.keys(URL_NORMALIZERS).some(
		(key) => domain === key || domain.endsWith(`.${key}`),
	);

	if (hasCustomNormalizer) {
		return pageKey;
	}

	const queryStartIndex = pageKey.indexOf("?");

	return queryStartIndex === -1 ? pageKey : pageKey.slice(0, queryStartIndex);
};

/** LIKE 패턴의 특수문자(`\` `%` `_`)를 이스케이프한 뒤 접두 일치 패턴을 만든다 */
export const toLikePrefixPattern = (value: string): string =>
	`${value.replace(/[\\%_]/g, "\\$&")}%`;

/** 아직 page_key가 비어 있는 옛 행을 원본 URL로 좁히는 접두 패턴. 쿼리 앞까지를 접두로 쓴다 */
export const getLegacyUrlPrefixPattern = (pageKey: string): string => {
	const queryStartIndex = pageKey.indexOf("?");

	return toLikePrefixPattern(
		queryStartIndex === -1 ? pageKey : pageKey.slice(0, queryStartIndex),
	);
};

/** URL의 도메인(소문자, 앞의 `www.` 제거). http(s)가 아니거나 파싱할 수 없으면 null */
export const getDomainFromUrl = (url: string): string | null => {
	try {
		const urlObj = new URL(url);

		if (urlObj.protocol !== "http:" && urlObj.protocol !== "https:") {
			return null;
		}

		const domain = urlObj.hostname.toLowerCase().replace(/^www\./, "");

		return domain || null;
	} catch {
		return null;
	}
};
