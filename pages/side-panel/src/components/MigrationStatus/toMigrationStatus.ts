import type { IFGuestMigrationResult } from "@web-memo/shared/utils";

/** 이전 안내 줄의 상태. 개수는 메모 기준이다. */
export type TMigrationStatus =
	| { phase: "idle" }
	| { phase: "running"; memoCount: number }
	| { phase: "done"; migratedMemoCount: number }
	| {
			phase: "partial";
			migratedMemoCount: number;
			failedMemoCount: number;
	  };

/**
 * 이전 결과를 안내 상태로 바꾼다.
 * @description 다른 탭이 이전 중이라 건너뛴 경우와 옮길 메모가 하나도 없던 경우(하이라이트만 옮긴 경우 포함)는 안내하지 않는다.
 * 하이라이트만 실패해도 실패로 안내한다 — 기기에 남았기 때문이다.
 */
export const toMigrationStatus = (
	result: IFGuestMigrationResult,
): TMigrationStatus => {
	if (result.isSkipped) return { phase: "idle" };

	if (result.failedMemoCount > 0 || result.failedHighlightCount > 0) {
		return {
			phase: "partial",
			migratedMemoCount: result.migratedMemoCount,
			failedMemoCount: result.failedMemoCount,
		};
	}

	return result.migratedMemoCount > 0
		? { phase: "done", migratedMemoCount: result.migratedMemoCount }
		: { phase: "idle" };
};
