import type { Database } from "@web-memo/shared/types";

export type InstallGuideMemo = Pick<
	Database["memo"]["Tables"]["memo"]["Row"],
	"id" | "memo" | "created_at" | "updated_at"
>;

/** 이 화면을 연 뒤 서버에 기록된 본문 있는 메모만 첫 메모로 인정한다. */
export function hasNewSavedMemo(
	memos: InstallGuideMemo[],
	startedAt: number,
	baseline?: ReadonlyMap<number, string>,
): boolean {
	return memos.some((memo) => {
		if (!memo.memo.trim()) return false;
		const savedAt = memo.updated_at ?? memo.created_at;
		if (savedAt === null || !(Date.parse(savedAt) >= startedAt)) return false;
		return baseline === undefined || baseline.get(memo.id) !== memo.memo;
	});
}

/**
 * 새 응답으로 첫 메모 저장 여부를 판정하고, 다음 판정에 쓸 기준선을 돌려준다.
 * @description 기준선이 없을 때(첫 응답)는 처음 지켜보는 경로만 가이드를 연 뒤 저장됐는지 판정한다.
 * 로그인으로 경로가 바뀐 경우의 첫 응답은 기준선으로만 쓴다. 계정으로 이전된 메모나 계정의 기존 메모가 저장으로 보이면 안 된다.
 */
export function judgeFirstMemoSave({
	memos,
	startedAt,
	baseline,
	isFirstSource,
}: {
	memos: InstallGuideMemo[];
	startedAt: number;
	baseline?: ReadonlyMap<number, string>;
	isFirstSource: boolean;
}): { isSaved: boolean; baseline: ReadonlyMap<number, string> } {
	const isBaselineOnly = baseline === undefined && !isFirstSource;

	return {
		isSaved: !isBaselineOnly && hasNewSavedMemo(memos, startedAt, baseline),
		baseline: baseline ?? new Map(memos.map((memo) => [memo.id, memo.memo])),
	};
}
