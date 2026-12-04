/**
 * 제안 워크플로가 개인 업무 로그 DB를 읽고 쓰는 노션 호출.
 *
 * 쓰는 속성은 `제안 상태`·`제안일`과 본문 `## 논의 필요` 한 줄뿐입니다. `상태`·`시작 단계`·
 * `실행 상태`는 읽기만 합니다 — 그 속성은 사람과 notion-orca 러너의 것입니다.
 */

import { requestJson } from "../shared/http.mjs";

const NOTION_API_URL = "https://api.notion.com/v1";

/** database_id 로 조회하는 마지막 안정 버전입니다. refactor-audit.mjs 와 같은 이유로 고정합니다. */
const NOTION_VERSION = "2022-06-28";

/** 모델에 넘기는 카드 본문 상한. 63장 × 이 길이가 한 번의 매칭 입력이 됩니다. */
const MAX_PAGE_TEXT_LENGTH = 800;

/** 노션 공개 API 한도(초당 3회)를 넘지 않게 연속 호출 사이에 두는 간격. */
const REQUEST_INTERVAL_MS = 350;

const headers = (token) => ({
	authorization: `Bearer ${token}`,
	"notion-version": NOTION_VERSION,
	"content-type": "application/json",
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const plainText = (richText = []) => richText.map((part) => part.plain_text ?? "").join("");

/** 노션 페이지 객체를 제안에 필요한 필드만 남긴 카드로 바꿉니다. */
export const toCard = (page) => {
	const properties = page.properties ?? {};
	const uniqueId = properties.ID?.unique_id;

	return {
		pageId: page.id,
		url: page.url,
		cardId: uniqueId?.number ? `${uniqueId.prefix ?? "DB"}-${uniqueId.number}` : "",
		title: plainText(properties["이름"]?.title).trim(),
		status: properties["상태"]?.status?.name ?? "",
		proposalState: properties["제안 상태"]?.select?.name ?? "",
		proposedAt: properties["제안일"]?.date?.start?.slice(0, 10) ?? "",
	};
};

/** 웹 메모 프로젝트 카드를 전부 읽습니다. 자리 계산과 후보 선정이 같은 목록을 씁니다. */
export const queryWebMemoCards = async ({ token, databaseId }) => {
	const cards = [];
	let cursor;

	do {
		const result = await requestJson(`${NOTION_API_URL}/databases/${databaseId}/query`, {
			method: "POST",
			headers: headers(token),
			body: JSON.stringify({
				filter: { property: "프로젝트", select: { equals: "웹 메모" } },
				page_size: 100,
				...(cursor ? { start_cursor: cursor } : {}),
			}),
		});

		cards.push(...result.results.map(toCard));
		cursor = result.has_more ? result.next_cursor : undefined;
	} while (cursor);

	return cards;
};

/** 블록 한 개에서 사람이 읽는 글만 뽑습니다. 제목에는 표식을 붙여 구조를 남깁니다. */
const blockText = (block) => {
	const body = block[block.type];
	const text = plainText(body?.rich_text).trim();

	if (!text) {
		return "";
	}

	return block.type.startsWith("heading_") ? `[${text}]` : text;
};

const isContentLine = (line) => line !== undefined && !(line.startsWith("[") && line.endsWith("]"));

/**
 * 카드 본문의 첫 장(최상위 블록 100개)을 한 문자열로 읽습니다.
 * 매칭에는 카드가 무엇을 하자는 것인지만 필요해서 하위 블록·다음 장은 읽지 않습니다.
 */
export const readPageText = async ({ token, pageId }) => {
	const result = await requestJson(`${NOTION_API_URL}/blocks/${pageId}/children?page_size=100`, {
		headers: headers(token),
	});
	const lines = result.results.map(blockText).filter(Boolean);
	// 템플릿의 빈 제목([기획서]·[TDL] 등)이 상한을 먹지 않게, 바로 뒤에 내용이 없는 제목은 뺍니다.
	const text = lines
		.filter((line, index) => !line.startsWith("[") || !line.endsWith("]") || isContentLine(lines[index + 1]))
		.join("\n");

	return text.length > MAX_PAGE_TEXT_LENGTH ? `${text.slice(0, MAX_PAGE_TEXT_LENGTH - 1)}…` : text;
};

/** 여러 카드의 본문을 한도에 맞춰 차례로 읽습니다. */
export const readPageTexts = async ({ token, pageIds }) => {
	const texts = {};

	for (const pageId of pageIds) {
		texts[pageId] = await readPageText({ token, pageId });
		await wait(REQUEST_INTERVAL_MS);
	}

	return texts;
};

/** `제안 상태`·`제안일`을 씁니다. date 가 null 이면 제안일은 건드리지 않습니다. */
export const updateProposalState = async ({ token, pageId, state, date = null }) =>
	requestJson(`${NOTION_API_URL}/pages/${pageId}`, {
		method: "PATCH",
		headers: headers(token),
		body: JSON.stringify({
			properties: {
				"제안 상태": { select: { name: state } },
				...(date ? { 제안일: { date: { start: date } } } : {}),
			},
		}),
	});

const isDiscussionHeading = (block) =>
	block.type?.startsWith("heading_") && blockText(block) === "[논의 필요]";

/**
 * 본문 `## 논의 필요` 바로 아래에 한 줄을 넣습니다. 제목이 없으면 본문 끝에 붙입니다.
 * 카드 본문의 첫 장에서만 찾습니다 — 템플릿대로라면 제목은 앞쪽에 있습니다.
 */
export const appendDiscussionLine = async ({ token, pageId, line }) => {
	const result = await requestJson(`${NOTION_API_URL}/blocks/${pageId}/children?page_size=100`, {
		headers: headers(token),
	});
	const discussion = result.results.find(isDiscussionHeading);

	await requestJson(`${NOTION_API_URL}/blocks/${pageId}/children`, {
		method: "PATCH",
		headers: headers(token),
		body: JSON.stringify({
			children: [
				{
					object: "block",
					type: "bulleted_list_item",
					bulleted_list_item: { rich_text: [{ type: "text", text: { content: line.slice(0, 1900) } }] },
				},
			],
			...(discussion ? { after: discussion.id } : {}),
		}),
	});
};
