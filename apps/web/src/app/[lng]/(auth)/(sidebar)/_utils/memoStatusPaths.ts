import { getLocalizedHref } from "@src/components/LocalizedLink/getLocalizedHref";
import type { Language } from "@src/modules/i18n";
import { PATHS } from "@web-memo/shared/constants";

/** 상태 필터(메모·위시리스트·읽는 중·중요)로 나뉜 메모 목록 경로. */
export const MEMO_STATUS_PATHS = [
	PATHS.memos,
	PATHS.memosWish,
	PATHS.memosReading,
	PATHS.memosStar,
] as const;

/** 현재 pathname이 상태 필터 목록 경로면 그 경로를, 아니면 undefined를 돌려준다. */
export function findMemoStatusPath(lng: Language, pathname: string) {
	return MEMO_STATUS_PATHS.find(
		(path) => getLocalizedHref(lng, path) === pathname,
	);
}
