import { describe, expect, it } from "vitest";
import { buildMessageUrl, parseMatchResult } from "../post-proposals.mjs";
import { buildDiscussionLine, buildProposalMessage, escapeMrkdwn } from "../proposal-blocks.mjs";

const proposal = {
	pageId: "page-1",
	summary: "최신순 고정이라 오래된 메모를 찾기 어렵다",
	size: "작음",
	scope: "웹·확장 UI",
	feedbackIds: ["3", "4"],
	feedback: [
		{ id: 3, source: "uninstall", date: "2026-11-03", text: "정렬" },
		{ id: 4, source: "feedback", date: "2026-11-04", text: "정렬" },
	],
	gaEvents: ["memo_save"],
	gaTier: 3,
	competitors: ["glasp"],
	score: 10,
	card: {
		pageId: "page-1",
		cardId: "DB-1348",
		url: "https://www.notion.so/page-1",
		title: "메모 목록 <정렬> 선택",
		status: "백로그",
		proposalState: "",
		proposedAt: "",
	},
};

describe("buildProposalMessage", () => {
	const message = buildProposalMessage({ proposal, occupied: 3 });
	const texts = message.blocks
		.filter((block) => block.type === "section")
		.map((block) => (block as { text: { text: string } }).text.text)
		.join("\n");

	it("자리·제목·근거·크기·카드 링크를 싣고 제목을 이스케이프한다", () => {
		expect(texts).toContain("자리 3/10");
		expect(texts).toContain("메모 목록 &lt;정렬&gt; 선택");
		expect(texts).toContain("점수 10");
		expect(texts).toContain("피드백 2건 — 언인스톨 1, 피드백 폼 1");
		expect(texts).toContain("?id=3|#3");
		expect(texts).toContain("사용 상");
		expect(texts).toContain("경쟁사 1곳 — glasp");
		expect(texts).toContain("예상 크기: 작음 (웹·확장 UI)");
		expect(texts).toContain("<https://www.notion.so/page-1|DB-1348>");
	});

	it("네 버튼은 action_id 가 propose_* 이고 value 는 페이지 id 다", () => {
		const actions = message.blocks.find((block) => block.type === "actions") as {
			elements: Array<{ action_id: string; value: string }>;
		};

		expect(actions.elements.map((element) => element.action_id)).toEqual([
			"propose_build",
			"propose_build_codex",
			"propose_snooze",
			"propose_never",
		]);
		expect(new Set(actions.elements.map((element) => element.value))).toEqual(new Set(["page-1"]));
	});
});

describe("buildDiscussionLine", () => {
	it("점수와 근거, Slack 링크를 한 줄로 남긴다", () => {
		expect(
			buildDiscussionLine({
				proposal,
				date: "2026-12-04",
				messageUrl: buildMessageUrl("C0CQA5E84AC", "1796369197.123456"),
			}),
		).toBe(
			"[제안 2026-12-04] 점수 10 · 피드백 2건(#3, #4) · GA 상(memo_save) · 경쟁사 glasp · 예상 크기 작음 — Slack: https://web-memohq.slack.com/archives/C0CQA5E84AC/p1796369197123456",
		);
	});
});

describe("parseMatchResult", () => {
	it("문자열·객체를 받고 matches 가 없으면 던진다", () => {
		expect(parseMatchResult('{"matches":[]}')).toEqual([]);
		expect(parseMatchResult({ matches: [{ pageId: "a" }] })).toEqual([{ pageId: "a" }]);
		expect(() => parseMatchResult({})).toThrow("matches");
	});
});

describe("escapeMrkdwn", () => {
	it("& < > 를 이스케이프한다", () => {
		expect(escapeMrkdwn("a & <b>")).toBe("a &amp; &lt;b&gt;");
	});
});
