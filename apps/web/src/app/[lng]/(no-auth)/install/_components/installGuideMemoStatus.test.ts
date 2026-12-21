import { describe, expect, it } from "vitest";
import { hasNewSavedMemo, judgeFirstMemoSave } from "./installGuideMemoStatus";

const startedAt = Date.parse("2026-12-04T10:00:00.000Z");

describe("hasNewSavedMemo", () => {
	it("기존 메모나 빈 본문은 첫 메모로 인정하지 않는다", () => {
		expect(
			hasNewSavedMemo(
				[
					{
						id: 1,
						memo: "기존 내용",
						created_at: "2026-12-03T10:00:00Z",
						updated_at: "2026-12-03T10:00:00Z",
					},
					{
						id: 2,
						memo: "  \n ",
						created_at: "2026-12-04T10:00:01Z",
						updated_at: "2026-12-04T10:00:01Z",
					},
				],
				startedAt,
			),
		).toBe(false);
		expect(
			hasNewSavedMemo(
				[{ id: 3, memo: "날짜 오류", created_at: null, updated_at: "invalid" }],
				startedAt,
			),
		).toBe(false);
	});

	it("화면을 연 뒤 저장된 새 메모나 기존 메모의 본문 갱신을 인정한다", () => {
		expect(
			hasNewSavedMemo(
				[
					{
						id: 1,
						memo: "새 내용",
						created_at: "2026-12-03T10:00:00Z",
						updated_at: "2026-12-04T10:00:01Z",
					},
				],
				startedAt,
			),
		).toBe(true);
		expect(
			hasNewSavedMemo(
				[
					{
						id: 2,
						memo: "새 메모",
						created_at: "2026-12-04T10:00:01Z",
						updated_at: null,
					},
				],
				startedAt,
			),
		).toBe(true);
	});

	it("초기 조회 뒤에는 새 ID 또는 실제 본문 변화만 인정한다", () => {
		const baseline = new Map([[1, "기존 내용"]]);
		const oldMemo = {
			id: 1,
			memo: "기존 내용",
			created_at: "2026-12-03T10:00:00Z",
			updated_at: "2026-12-04T10:00:01Z",
		};
		expect(hasNewSavedMemo([oldMemo], startedAt, baseline)).toBe(false);
		expect(
			hasNewSavedMemo(
				[{ ...oldMemo, memo: "수정된 본문" }],
				startedAt,
				baseline,
			),
		).toBe(true);
		expect(
			hasNewSavedMemo(
				[{ ...oldMemo, id: 2, memo: "새 메모" }],
				startedAt,
				baseline,
			),
		).toBe(true);
	});
});

describe("judgeFirstMemoSave", () => {
	const savedMemo = {
		id: 1,
		memo: "계정으로 옮겨진 메모",
		created_at: "2026-12-04T10:00:05Z",
		updated_at: "2026-12-04T10:00:05Z",
	};

	it("처음 지켜보는 경로는 첫 응답에서도 가이드를 연 뒤 저장된 메모를 인정한다", () => {
		const result = judgeFirstMemoSave({
			memos: [savedMemo],
			startedAt,
			isFirstSource: true,
		});

		expect(result.isSaved).toBe(true);
	});

	it("로그인으로 경로가 바뀐 뒤 첫 응답은 기준선으로만 쓰고 저장으로 보지 않는다", () => {
		const result = judgeFirstMemoSave({
			memos: [savedMemo],
			startedAt,
			isFirstSource: false,
		});

		expect(result.isSaved).toBe(false);
		expect(result.baseline.get(1)).toBe("계정으로 옮겨진 메모");
	});

	it("바뀐 경로에서도 기준선을 잡은 뒤 본문이 바뀌거나 새 메모가 생기면 인정한다", () => {
		const { baseline } = judgeFirstMemoSave({
			memos: [savedMemo],
			startedAt,
			isFirstSource: false,
		});

		expect(
			judgeFirstMemoSave({
				memos: [savedMemo],
				startedAt,
				baseline,
				isFirstSource: false,
			}).isSaved,
		).toBe(false);
		expect(
			judgeFirstMemoSave({
				memos: [{ ...savedMemo, memo: "수정한 본문" }],
				startedAt,
				baseline,
				isFirstSource: false,
			}).isSaved,
		).toBe(true);
		expect(
			judgeFirstMemoSave({
				memos: [savedMemo, { ...savedMemo, id: 2, memo: "새 메모" }],
				startedAt,
				baseline,
				isFirstSource: false,
			}).isSaved,
		).toBe(true);
	});
});
