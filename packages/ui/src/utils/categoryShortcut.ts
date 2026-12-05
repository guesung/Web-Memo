import { commandScore } from "./commandScore";

/** 번호 단축키를 붙이는 앞쪽 항목 수. Alt/Option+1~9 */
export const CATEGORY_SHORTCUT_COUNT = 9;

/**
 * 검색어로 거른 카테고리를 화면에 보일 순서로 돌려준다
 *
 * @description
 * cmdk 기본 필터와 같은 규칙이다 — 검색어가 없으면 원래 순서, 있으면 점수가 0보다 큰 것만
 * 점수 내림차순(동점은 원래 순서). 단축키 번호가 이 순서를 그대로 따른다.
 */
export function getVisibleCategories<TCategory extends { name: string }>(
	categories: TCategory[],
	search: string,
): TCategory[] {
	if (!search) return categories;

	return categories
		.map((category, index) => ({
			category,
			index,
			score: commandScore(category.name.trim(), search),
		}))
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score || a.index - b.index)
		.map(({ category }) => category);
}

/** 단축키 입력으로 볼 키 이벤트의 필드 */
interface IFShortcutKeyEvent {
	code: string;
	altKey: boolean;
	metaKey: boolean;
	ctrlKey: boolean;
	shiftKey: boolean;
	isComposing: boolean;
}

/**
 * Alt/Option만 누른 채 숫자 1~9를 눌렀으면 0부터 센 순번을, 아니면 null을 돌려준다
 *
 * @description
 * Mac에서 Option+숫자는 `key`가 ¡·™ 같은 특수문자가 되므로 물리 키(`code`)로 판별한다.
 * Cmd/Ctrl/Shift가 함께 눌렸거나(Windows AltGr = Ctrl+Alt 포함) 한글 조합 중이면 단축키로 보지 않는다.
 */
export function getCategoryShortcutIndex(
	event: IFShortcutKeyEvent,
): number | null {
	if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) {
		return null;
	}
	if (event.isComposing) return null;

	const match = /^Digit([1-9])$/.exec(event.code);
	if (!match) return null;
	return Number(match[1]) - 1;
}

/** 단축키를 사람이 읽는 이름으로. 보이는 힌트(`⌥1`/`Alt+1`)와 스크린 리더 문구(`Option 1`/`Alt 1`)에 쓴다 */
export function getCategoryShortcutKeyLabels(order: number, isMac: boolean) {
	return isMac
		? { hint: `⌥${order}`, spoken: `Option ${order}` }
		: { hint: `Alt+${order}`, spoken: `Alt ${order}` };
}
