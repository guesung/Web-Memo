import { describe, expect, it, vi } from "vitest";
import { toMigrationStatus } from "../toMigrationStatus";

vi.mock("@web-memo/shared/utils", () => ({}));

const result = {
	isSkipped: false,
	migratedMemoCount: 0,
	failedMemoCount: 0,
	migratedHighlightCount: 0,
	failedHighlightCount: 0,
};

describe("toMigrationStatus", () => {
	it("모두 옮겼으면 완료 개수를 담는다", () => {
		expect(toMigrationStatus({ ...result, migratedMemoCount: 3 })).toEqual({
			phase: "done",
			migratedMemoCount: 3,
		});
	});

	it("옮길 메모가 없었으면 안내하지 않는다", () => {
		expect(toMigrationStatus({ ...result, migratedHighlightCount: 2 })).toEqual(
			{ phase: "idle" },
		);
	});

	it("일부 실패하면 성공·실패 개수를 함께 담는다", () => {
		expect(
			toMigrationStatus({
				...result,
				migratedMemoCount: 2,
				failedMemoCount: 1,
			}),
		).toEqual({ phase: "partial", migratedMemoCount: 2, failedMemoCount: 1 });
	});

	it("하이라이트만 실패해도 실패로 안내한다", () => {
		expect(
			toMigrationStatus({ ...result, failedHighlightCount: 1 }),
		).toMatchObject({ phase: "partial", failedMemoCount: 0 });
	});

	it("다른 탭이 이전 중이라 건너뛰었으면 안내하지 않는다", () => {
		expect(toMigrationStatus({ ...result, isSkipped: true })).toEqual({
			phase: "idle",
		});
	});
});
