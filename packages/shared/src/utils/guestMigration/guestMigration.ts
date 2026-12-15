import type { HighlightRow, MemoRow } from "../../types";
import type { IFHighlightStore } from "../highlightStore/highlightStore";
import { LocalHighlightService } from "../highlightStore/localHighlightService";
import { LocalMemoService } from "../memoStore/localMemoService";
import type { IFMemoStore } from "../memoStore/memoStore";
import { getPageKey } from "../Url";

/**
 * 오프라인 대기열을 담는 chrome.storage.local 키. 기기 메모("guestMemos")와 분리돼 있다.
 * @description 사이드 패널의 `offlineMemoQueueStorage.ts`가 같은 값을 쓴다. 그쪽은 `@web-memo/shared/utils` 배럴(환경 변수를 읽는다)을
 * 가져오면 단위 테스트가 깨져 값을 따로 두므로, 바꿀 때 함께 바꾼다.
 */
export const OFFLINE_MEMO_QUEUE_STORAGE_KEY = "offlineMemoQueue";

const MIGRATION_LOCK_NAME = "web-memo:guest-migration";

/** 이전 한 번의 결과. 개수는 항목 단위다. */
export interface IFGuestMigrationResult {
	/** 이미 다른 탭·창이 이전 중이라 이번에는 하지 않았다 */
	isSkipped: boolean;
	migratedMemoCount: number;
	failedMemoCount: number;
	migratedHighlightCount: number;
	failedHighlightCount: number;
}

interface IFMigrateGuestDataParams {
	userId: string;
	/** 계정(서버) 메모 저장소 */
	memoStore: Pick<IFMemoStore, "insertMemo">;
	/** 계정(서버) 하이라이트 저장소 */
	highlightStore: Pick<IFHighlightStore, "insertHighlight">;
}

const EMPTY_RESULT: IFGuestMigrationResult = {
	isSkipped: false,
	migratedMemoCount: 0,
	failedMemoCount: 0,
	migratedHighlightCount: 0,
	failedHighlightCount: 0,
};

/** 서버가 정하는 값(id·집계 수·소유자)을 빼고, 사용자가 쓴 내용과 토글만 옮긴다. */
const toMemoInsert = (memo: MemoRow, userId: string) => ({
	user_id: userId,
	url: memo.url,
	title: memo.title,
	memo: memo.memo,
	favIconUrl: memo.favIconUrl,
	impression: memo.impression,
	actionItem: memo.actionItem,
	isWish: memo.isWish,
	isStar: memo.isStar,
	isReading: memo.isReading,
	plannedDate: memo.plannedDate,
	created_at: memo.created_at,
	updated_at: memo.updated_at,
});

const toHighlightInsert = (highlight: HighlightRow, userId: string) => ({
	user_id: userId,
	url: highlight.url,
	title: highlight.title,
	favIconUrl: highlight.favIconUrl,
	exact_text: highlight.exact_text,
	prefix_text: highlight.prefix_text,
	suffix_text: highlight.suffix_text,
	text_position_start: highlight.text_position_start,
	color: highlight.color,
	note: highlight.note,
	created_at: highlight.created_at,
	updated_at: highlight.updated_at,
});

/** 응답의 오류든 던져진 오류든 "실패"로 묶는다. 저장소가 던지는 경우(네트워크 단절 등)도 한 항목의 실패일 뿐이다. */
const isInserted = async (
	insert: () => PromiseLike<{ error: unknown }>,
): Promise<boolean> => {
	try {
		const { error } = await insert();
		return !error;
	} catch {
		return false;
	}
};

const safePageKey = (url: string) => {
	try {
		return getPageKey(url);
	} catch {
		return url;
	}
};

/**
 * 이 계정으로 옮길 기기 메모 개수. 로그아웃 경고와 안내의 N이다.
 * @description 기기에 남은 비로그인 메모(이전 실패분·진행 중 포함)와 이 계정의 오프라인 대기열 항목을 센다.
 * 대기열 항목은 이미 `userId`가 태그돼 있어 개수만 센다.
 */
export const countPendingGuestMemos = async (
	userId: string,
	localMemoService = new LocalMemoService(),
) => {
	const deviceMemoCount = await localMemoService.countPendingFor(userId);
	const stored = await chrome.storage.local.get(OFFLINE_MEMO_QUEUE_STORAGE_KEY);
	const queue: unknown = stored[OFFLINE_MEMO_QUEUE_STORAGE_KEY];
	const queuedCount = Array.isArray(queue)
		? queue.filter(
				(item) =>
					typeof item === "object" &&
					item !== null &&
					(item as { userId?: unknown }).userId === userId,
			).length
		: 0;

	return deviceMemoCount + queuedCount;
};

/**
 * 기기 메모와 하이라이트를 계정으로 옮긴다.
 * @description 메모를 먼저, 하이라이트를 나중에 서버에 넣는다. 서버 트리거(`ensure_memo_for_highlight`)가
 * 같은 페이지에 메모가 없을 때 빈 메모를 만들기 때문이다. 같은 URL의 메모가 계정에 있어도 합치지 않고 항상 새로 넣는다.
 * 항목마다 성공하면 그 항목만 기기에서 지우므로, 중간에 끊기거나 실패해도 남은 항목을 다음 실행이 이어 옮긴다.
 * 실패한 메모의 페이지에 속한 하이라이트는 이번에 넣지 않고 남겨, 서버가 그 페이지에 빈 메모를 만들지 않게 한다.
 * 같은 기기에서 둘 이상 동시에 돌지 않도록 Web Locks로 직렬화하며, 이미 돌고 있으면 건너뛴다.
 * 다른 계정으로 귀속된 항목은 옮기지 않고 그대로 둔다.
 */
export const migrateGuestData = async (
	params: IFMigrateGuestDataParams,
	localMemoService = new LocalMemoService(),
	localHighlightService = new LocalHighlightService(),
): Promise<IFGuestMigrationResult> => {
	const run = () => migrate(params, localMemoService, localHighlightService);

	if (typeof navigator === "undefined" || !navigator.locks?.request) {
		return run();
	}
	const result = await navigator.locks.request(
		MIGRATION_LOCK_NAME,
		{ ifAvailable: true },
		(lock) => (lock ? run() : null),
	);
	return result ?? { ...EMPTY_RESULT, isSkipped: true };
};

const migrate = async (
	{ userId, memoStore, highlightStore }: IFMigrateGuestDataParams,
	localMemoService: LocalMemoService,
	localHighlightService: LocalHighlightService,
): Promise<IFGuestMigrationResult> => {
	await localMemoService.claimForUser(userId);
	await localHighlightService.claimForUser(userId);

	const memos = await localMemoService.getMemosClaimedBy(userId);
	const highlights = await localHighlightService.getHighlightsClaimedBy(userId);
	const result = { ...EMPTY_RESULT };
	const failedMemoPageKeys = new Set<string>();

	for (const memo of memos) {
		const isMigrated = await isInserted(() =>
			memoStore.insertMemo(toMemoInsert(memo, userId)),
		);
		if (!isMigrated) {
			result.failedMemoCount += 1;
			failedMemoPageKeys.add(safePageKey(memo.page_key || memo.url));
			continue;
		}
		await localMemoService.removeMemo(memo.id);
		result.migratedMemoCount += 1;
	}

	for (const highlight of highlights) {
		const hasUnmigratedMemo = failedMemoPageKeys.has(
			safePageKey(highlight.page_key || highlight.url),
		);
		const isMigrated =
			!hasUnmigratedMemo &&
			(await isInserted(() =>
				highlightStore.insertHighlight(toHighlightInsert(highlight, userId)),
			));
		if (!isMigrated) {
			result.failedHighlightCount += 1;
			continue;
		}
		await localHighlightService.deleteHighlight(highlight.id);
		result.migratedHighlightCount += 1;
	}

	return result;
};
