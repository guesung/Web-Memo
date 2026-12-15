// @vitest-environment jsdom

import type { HighlightMemoLink, HighlightRow } from "@web-memo/shared/types";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HighlightQuote } from "../HighlightQuote";

const mocks = vi.hoisted(() => ({ saveNote: vi.fn() }));
vi.mock("@src/modules/i18n/util.client", () => ({
	default: () => ({ t: (key: string) => key }),
}));
vi.mock("@web-memo/shared/modules/analytics", () => ({
	analytics: { trackEvent: vi.fn() },
}));
vi.mock("../../_hooks", () => ({
	useHighlightNoteMutation: () => ({ mutate: mocks.saveNote }),
	useHighlightDeleteMutation: () => ({
		mutateAsync: vi.fn(),
		isPending: false,
	}),
}));
vi.mock("../HighlightQuoteMenu", () => ({ HighlightQuoteMenu: () => null }));
vi.mock("../HighlightDeleteDialog", () => ({
	HighlightDeleteDialog: () => null,
}));
vi.mock("@web-memo/ui", () => ({ toast: vi.fn() }));
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
});
afterEach(async () => {
	await act(async () => root.unmount());
	container.remove();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});
const renderQuote = async (
	note: string | null,
	options: {
		link?: HighlightMemoLink;
		isLinkLoading?: boolean;
		isLinkError?: boolean;
	} = {},
) => {
	await act(async () =>
		root.render(
			createElement(HighlightQuote, {
				lng: "ko",
				...options,
				highlight: {
					id: 7,
					url: "https://example.com/article",
					exact_text: "저장한 원문",
					color: "pink",
					note,
				} as HighlightRow,
			}),
		),
	);
};
describe("하이라이트 문장과 기존 메모", () => {
	it.each([null, "", "  "])(
		"빈 메모 %s에는 문장별 작성 CTA와 원문 보기 링크를 표시하지 않는다",
		async (note) => {
			await renderQuote(note);
			expect(container.querySelector("a")).toBeNull();
			expect(container.textContent).not.toContain("highlight.memo.source");
			expect(container.textContent).not.toContain("highlight.memo.sidePanel");
			expect(container.querySelector("form")).toBeNull();
			expect(container.querySelector("mark")?.textContent).toBe("저장한 원문");
			expect(container.querySelector("mark")?.className).toContain(
				"bg-transparent",
			);
			expect(container.querySelector("li")?.style.borderColor).toBe(
				"rgb(244, 114, 182)",
			);
		},
	);
	it("이미 연결된 메모는 기존 이동 경로를 유지한다", async () => {
		await renderQuote(null, {
			link: {
				memo_id: 42,
				memo: { id: 42, memo: "연결된 내용", deleted_at: null },
			} as HighlightMemoLink,
		});
		expect(
			container.querySelector('a[href="/ko/memos?id=42"]')?.textContent,
		).toBe("highlight.memo.open");
		expect(container.textContent).not.toContain("highlight.memo.sidePanel");
	});
	it("휴지통의 연결된 메모는 휴지통 보기 경로를 유지한다", async () => {
		await renderQuote(null, {
			link: {
				memo_id: 42,
				memo: { id: 42, memo: "연결된 내용", deleted_at: "2026-10-11" },
			} as HighlightMemoLink,
		});
		expect(
			container.querySelector('a[href="/ko/memos/trash"]')?.textContent,
		).toBe("highlight.memo.viewTrash");
		expect(container.textContent).not.toContain("highlight.memo.sidePanel");
	});
	it("기존 메모는 클릭하여 수정하고 저장할 수 있다", async () => {
		await renderQuote("기존 메모");
		const button = container.querySelector("button");
		expect(button?.textContent).toBe("기존 메모");
		await act(async () => button?.click());
		const textarea = container.querySelector("textarea");
		expect(textarea?.value).toBe("기존 메모");
		expect(document.activeElement).toBe(textarea);
		await act(async () => {
			const setter = Object.getOwnPropertyDescriptor(
				HTMLTextAreaElement.prototype,
				"value",
			)?.set;
			setter?.call(textarea, "수정한 메모");
			textarea?.dispatchEvent(new Event("input", { bubbles: true }));
		});
		await act(async () =>
			textarea?.dispatchEvent(new FocusEvent("focusout", { bubbles: true })),
		);
		expect(mocks.saveNote).toHaveBeenCalledWith(
			{ id: 7, note: "수정한 메모" },
			expect.objectContaining({
				onError: expect.any(Function),
				onSuccess: expect.any(Function),
			}),
		);
	});
});

it("기존 메모를 비운 저장이 실패하면 원래 메모와 편집 경로를 복구한다", async () => {
	await renderQuote("기존 메모");
	await act(async () => container.querySelector("button")?.click());
	const textarea = container.querySelector("textarea");
	await act(async () => {
		Object.getOwnPropertyDescriptor(
			HTMLTextAreaElement.prototype,
			"value",
		)?.set?.call(textarea, "");
		textarea?.dispatchEvent(new Event("input", { bubbles: true }));
	});
	await act(async () =>
		textarea?.dispatchEvent(new FocusEvent("focusout", { bubbles: true })),
	);
	expect(mocks.saveNote.mock.calls[0][0]).toEqual({ id: 7, note: "" });
	await act(async () =>
		mocks.saveNote.mock.calls[0][1].onError(new Error("실패")),
	);
	expect(container.querySelector('[role="alert"]')?.textContent).toBe(
		"memos.saveStatus.error",
	);
	expect(container.querySelector("button")?.textContent).toBe("기존 메모");
	await act(async () => container.querySelector("button")?.click());
	expect(container.querySelector("textarea")?.value).toBe("기존 메모");
});
