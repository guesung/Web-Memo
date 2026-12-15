import { describe, expect, it } from "vitest";
import {
	addDays,
	countOccupiedSlots,
	normalizeFeedback,
	planSlotCleanup,
	readCompetitorKeys,
	selectCandidates,
} from "../collect-candidates.mjs";

const card = (overrides: Record<string, string>) => ({
	pageId: "p",
	url: "https://notion.so/p",
	cardId: "DB-1",
	title: "카드",
	status: "백로그",
	proposalState: "",
	proposedAt: "",
	...overrides,
});

describe("자리 계산", () => {
	it("제안됨·진행 중만 자리를 차지한다", () => {
		const cards = [
			card({ pageId: "a", proposalState: "제안됨" }),
			card({ pageId: "b", proposalState: "진행 중" }),
			card({ pageId: "c", proposalState: "보류" }),
			card({ pageId: "d", proposalState: "배포됨" }),
			card({ pageId: "e" }),
		];

		expect(countOccupiedSlots(cards)).toBe(2);
	});

	it("진행 중인데 완료면 배포됨, 중단이면 보류로 정리하고 자리를 비운다", () => {
		const cards = [
			card({ pageId: "done", proposalState: "진행 중", status: "완료" }),
			card({ pageId: "stop", proposalState: "진행 중", status: "중단" }),
			card({ pageId: "doing", proposalState: "진행 중", status: "진행 중" }),
			card({ pageId: "asked", proposalState: "제안됨", status: "완료" }),
		];
		const cleanup = planSlotCleanup(cards);

		expect(cleanup.map(({ pageId, state }) => [pageId, state])).toEqual([
			["done", "배포됨"],
			["stop", "보류"],
		]);
		expect(countOccupiedSlots(cards, cleanup)).toBe(2);
	});
});

describe("selectCandidates", () => {
	const today = "2026-12-04";

	it("백로그이면서 제안한 적 없는 카드를 고른다", () => {
		const picked = selectCandidates(
			[
				card({ pageId: "new" }),
				card({ pageId: "started", status: "진행 중" }),
				card({ pageId: "never", proposalState: "다신 X" }),
				card({ pageId: "asked", proposalState: "제안됨" }),
				card({ pageId: "untitled", title: "" }),
			],
			today,
		);

		expect(picked.map((item) => item.pageId)).toEqual(["new"]);
	});

	it("보류는 28일이 지나야 다시 후보가 된다", () => {
		const picked = selectCandidates(
			[
				card({ pageId: "fresh", proposalState: "보류", proposedAt: addDays(today, -27) }),
				card({ pageId: "due", proposalState: "보류", proposedAt: addDays(today, -28) }),
			],
			today,
		);

		expect(picked.map((item) => item.pageId)).toEqual(["due"]);
	});
});

describe("normalizeFeedback", () => {
	it("방문 기록과 글 없는 언인스톨은 버리고, 사유를 붙여 글만 남긴다", () => {
		const rows = [
			{ id: 1, content: '{"type":"uninstall_page_visit","timestamp":"x"}', created_at: "2026-11-01T00:00:00Z" },
			{ id: 2, content: '{"type":"uninstall","reason":"not_useful","feedback":""}', created_at: "2026-11-02T00:00:00Z" },
			{ id: 3, content: '{"type":"uninstall","reason":"hard_to_use","feedback":"정렬이 안 돼요"}', created_at: "2026-11-03T00:00:00Z" },
			{ id: 4, content: "다크 모드 주세요", created_at: "2026-11-04T00:00:00Z" },
			{ id: 5, content: null, created_at: "2026-11-05T00:00:00Z" },
		];

		expect(normalizeFeedback(rows)).toEqual([
			{ id: 3, source: "uninstall", date: "2026-11-03", text: "[삭제 사유: 쓰기 어려웠어요] 정렬이 안 돼요" },
			{ id: 4, source: "feedback", date: "2026-11-04", text: "다크 모드 주세요" },
		]);
	});
});

describe("readCompetitorKeys", () => {
	it("COMPARE_PRODUCTS 의 제품 키만 뽑고 웹 메모 자신은 뺀다", () => {
		const source = `
export const COMPARE_PRODUCTS = [
	{ key: "webMemo", sources: [] },
	{ key: "glasp", sources: [] },
];
export const COMPARE_CRITERIA = [{ key: "youtube" }];`;

		expect(readCompetitorKeys(source)).toEqual(["glasp"]);
	});
});
