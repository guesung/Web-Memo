import { describe, expect, it } from "vitest";
import { hasNewSavedMemo } from "../installGuideMemoStatus";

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
