import { getNotionToken } from "./config";

const NOTION_API_ORIGIN = "https://api.notion.com/v1";

/** .github/scripts/propose/notion.mjs 와 같은 버전입니다. */
const NOTION_VERSION = "2022-06-28";

const buildHeaders = (): HeadersInit => ({
	authorization: `Bearer ${getNotionToken()}`,
	"notion-version": NOTION_VERSION,
	"content-type": "application/json",
});

/** 제안 버튼 처리에 필요한 카드 정보. */
export interface IFProposalCard {
	title: string;
	url: string;
	/** `제안 상태` select 값. 비어 있으면 "". */
	proposalState: string;
}

interface IFNotionPage {
	url: string;
	properties: Record<string, Record<string, unknown>>;
}

const readTitle = (page: IFNotionPage): string =>
	((page.properties["이름"]?.title as Array<{ plain_text?: string }>) ?? [])
		.map((part) => part.plain_text ?? "")
		.join("")
		.trim();

const callNotion = async (
	path: string,
	init: RequestInit = {},
): Promise<IFNotionPage> => {
	const response = await fetch(`${NOTION_API_ORIGIN}${path}`, {
		...init,
		headers: buildHeaders(),
	});

	if (!response.ok) {
		throw new Error(
			`노션 ${init.method ?? "GET"} ${path} 실패: ${response.status} ${(await response.text()).slice(0, 200)}`,
		);
	}

	return (await response.json()) as IFNotionPage;
};

/** 버튼을 누른 순간의 카드 상태를 노션에서 다시 읽습니다. 메시지에 실린 값은 믿지 않습니다. */
export const fetchProposalCard = async (
	pageId: string,
): Promise<IFProposalCard> => {
	const page = await callNotion(`/pages/${pageId}`);
	const select = page.properties["제안 상태"]?.select as
		| { name?: string }
		| null
		| undefined;

	return {
		title: readTitle(page),
		url: page.url,
		proposalState: select?.name ?? "",
	};
};

/** 카드 속성을 갱신합니다. 속성 이름·값 모양은 노션 API 그대로입니다. */
export const updateNotionPageProperties = async ({
	pageId,
	properties,
}: {
	pageId: string;
	properties: Record<string, unknown>;
}): Promise<void> => {
	await callNotion(`/pages/${pageId}`, {
		method: "PATCH",
		body: JSON.stringify({ properties }),
	});
};
