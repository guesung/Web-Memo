import type { Database } from "@web-memo/shared/types";

type Memo = Pick<
	Database["memo"]["Tables"]["memo"]["Row"],
	"id" | "memo" | "created_at" | "updated_at"
>;

/** 이 화면을 연 뒤 서버에 기록된 본문 있는 메모만 첫 메모로 인정한다. */
export function hasNewSavedMemo(
	memos: Memo[],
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
