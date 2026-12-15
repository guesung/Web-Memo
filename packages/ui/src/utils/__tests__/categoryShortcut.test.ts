import { describe, expect, it } from "vitest";

import {
	getCategoryShortcutIndex,
	getCategoryShortcutKeyLabels,
	getVisibleCategories,
} from "../categoryShortcut";

const keyEvent = (
	overrides: Partial<Parameters<typeof getCategoryShortcutIndex>[0]>,
) => ({
	code: "Digit1",
	altKey: true,
	metaKey: false,
	ctrlKey: false,
	shiftKey: false,
	isComposing: false,
	...overrides,
});

describe("getVisibleCategories", () => {
	const categories = [
		{ name: "아이디어" },
		{ name: "2분기 회고" },
		{ name: "업무" },
		{ name: "읽을거리 2024" },
	];

	it("검색어가 없으면 원래 순서 그대로다", () => {
		expect(getVisibleCategories(categories, "")).toEqual(categories);
	});

	it("검색어가 있으면 맞는 것만 점수순으로, 동점은 원래 순서로 돌려준다", () => {
		expect(
			getVisibleCategories(categories, "2").map(({ name }) => name),
		).toEqual(["2분기 회고", "읽을거리 2024"]);
	});

	it("맞는 것이 없으면 빈 배열이다", () => {
		expect(getVisibleCategories(categories, "zzz")).toEqual([]);
	});
});

describe("getCategoryShortcutIndex", () => {
	it("Alt/Option+Digit1~9면 0부터 센 순번을 돌려준다", () => {
		expect(getCategoryShortcutIndex(keyEvent({ code: "Digit1" }))).toBe(0);
		expect(getCategoryShortcutIndex(keyEvent({ code: "Digit9" }))).toBe(8);
	});

	it("Digit0·Numpad는 단축키가 아니다", () => {
		expect(getCategoryShortcutIndex(keyEvent({ code: "Digit0" }))).toBeNull();
		expect(getCategoryShortcutIndex(keyEvent({ code: "Numpad1" }))).toBeNull();
	});

	it("Alt 없이 숫자만 누르면 단축키가 아니다", () => {
		expect(getCategoryShortcutIndex(keyEvent({ altKey: false }))).toBeNull();
	});

	it("Cmd·Ctrl·Shift가 함께 눌리면 단축키가 아니다", () => {
		expect(getCategoryShortcutIndex(keyEvent({ metaKey: true }))).toBeNull();
		expect(getCategoryShortcutIndex(keyEvent({ ctrlKey: true }))).toBeNull();
		expect(getCategoryShortcutIndex(keyEvent({ shiftKey: true }))).toBeNull();
	});

	it("한글 조합 중이면 단축키가 아니다", () => {
		expect(
			getCategoryShortcutIndex(keyEvent({ isComposing: true })),
		).toBeNull();
	});
});

describe("getCategoryShortcutKeyLabels", () => {
	it("Mac은 ⌥ 기호, 그 외는 Alt로 표기한다", () => {
		expect(getCategoryShortcutKeyLabels(2, true)).toEqual({
			hint: "⌥2",
			spoken: "Option 2",
		});
		expect(getCategoryShortcutKeyLabels(2, false)).toEqual({
			hint: "Alt+2",
			spoken: "Alt 2",
		});
	});
});
