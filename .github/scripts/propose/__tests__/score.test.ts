import { describe, expect, it } from "vitest";
import { buildGaTiers, rankProposals } from "../score.mjs";

const candidate = (pageId: string, cardId: string) => ({
	pageId,
	cardId,
	url: `https://notion.so/${pageId}`,
	title: `카드 ${cardId}`,
	status: "백로그",
	proposalState: "",
	proposedAt: "",
});

const usageRows = [
	{ eventName: "memo_save", users: 90 },
	{ eventName: "summary_open", users: 50 },
	{ eventName: "export_click", users: 10 },
	{ eventName: "dead_event", users: 0 },
];

const base = {
	candidates: [candidate("a", "DB-10"), candidate("b", "DB-2"), candidate("c", "DB-3")],
	feedback: [
		{ id: 1, source: "feedback", date: "2026-11-01", text: "정렬" },
		{ id: 2, source: "uninstall", date: "2026-11-02", text: "정렬" },
	],
	usageRows,
	competitorKeys: ["glasp", "liner"],
	freeSlots: 5,
};

describe("buildGaTiers", () => {
	it("사용자 수 순위의 1/3 씩 상·중·하로 나누고 0명은 빼다", () => {
		expect(buildGaTiers(usageRows)).toEqual({ memo_save: 3, summary_open: 2, export_click: 1 });
	});
});

describe("rankProposals", () => {
	it("피드백×3 + GA 등급 + 경쟁사 수로 점수를 매기고 높은 순으로 둔다", () => {
		const ranked = rankProposals({
			...base,
			matches: [
				{ pageId: "a", feedbackIds: [], gaEvents: ["export_click"], competitors: ["glasp"] },
				{ pageId: "b", feedbackIds: [1, 2], gaEvents: ["memo_save"], competitors: [] },
			],
		});

		expect(ranked.map((item) => [item.pageId, item.score])).toEqual([
			["b", 9],
			["a", 2],
		]);
		expect(ranked[0].feedback.map((item) => item.id)).toEqual([1, 2]);
	});

	it("없는 피드백 id·이벤트·경쟁사는 버리고 근거 0 카드는 올리지 않는다", () => {
		const ranked = rankProposals({
			...base,
			matches: [
				{ pageId: "a", feedbackIds: [999], gaEvents: ["dead_event", "made_up"], competitors: ["notion"] },
			],
		});

		expect(ranked).toEqual([]);
	});

	it("「하지 않을 것」에 걸리거나 이미 된 카드, 후보 밖 카드는 뺀다", () => {
		const ranked = rankProposals({
			...base,
			matches: [
				{ pageId: "a", feedbackIds: [1], identityConflict: true },
				{ pageId: "b", feedbackIds: [1], alreadyDone: true },
				{ pageId: "zzz", feedbackIds: [1] },
				{ pageId: "c", feedbackIds: [2] },
			],
		});

		expect(ranked.map((item) => item.pageId)).toEqual(["c"]);
	});

	it("빈자리 수만큼만 돌려주고 동점이면 카드 번호가 앞선 쪽을 먼저 둔다", () => {
		const ranked = rankProposals({
			...base,
			freeSlots: 2,
			matches: [
				{ pageId: "a", competitors: ["glasp"] },
				{ pageId: "b", competitors: ["liner"] },
				{ pageId: "c", competitors: ["glasp"] },
			],
		});

		expect(ranked.map((item) => item.card.cardId)).toEqual(["DB-2", "DB-3"]);
	});
});
