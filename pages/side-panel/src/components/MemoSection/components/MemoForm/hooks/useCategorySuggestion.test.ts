// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearAiLock, getAiLock } from "../../../../../utils/aiLock";
import { AiRequestError } from "../../../../../utils/aiRequest";
import { useCategorySuggestion } from "./useCategorySuggestion";

const mocks = vi.hoisted(() => ({
	request: vi.fn(),
	captureException: vi.fn(),
	trackEvent: vi.fn(),
	toast: vi.fn(),
	getTabInfo: vi.fn(),
	onSelect: vi.fn(),
	onAiApplied: vi.fn(),
	getValues: vi.fn(),
	values: { categoryId: null as number | null, memo: "첫 메모" },
	categories: [{ id: 7, name: "개발" }] as
		| { id: number; name: string }[]
		| undefined,
	currentMemoId: 1 as number | null,
	firstSavedMemoId: null as number | null,
	isFirstSavedMemoReady: false,
	siblingCategoryId: null as number | null,
	tab: { url: "https://example.com/a", title: "Article" },
}));

vi.mock("./requestCategorySuggestion", () => ({
	requestCategorySuggestion: mocks.request,
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useQuery: () => ({ data: mocks.tab }),
}));
vi.mock("@web-memo/shared/hooks", () => ({
	useCategoryQuery: () => ({ categories: mocks.categories }),
	tabQueryOptions: () => ({ queryKey: ["tab"] }),
}));
vi.mock("@web-memo/shared/modules/analytics", () => ({
	analytics: { trackEvent: mocks.trackEvent },
}));
vi.mock("@web-memo/ui", () => ({ toast: mocks.toast }));
vi.mock("@web-memo/shared/utils/extension", () => ({
	getTabInfo: mocks.getTabInfo,
	I18n: { get: (key: string) => key },
}));
vi.mock("@sentry/react", () => ({ captureException: mocks.captureException }));
vi.mock("@web-memo/env", () => ({
	CONFIG: { webUrl: "https://web.example.com" },
}));
vi.mock("react-hook-form", () => ({
	useFormContext: () => ({
		getValues: mocks.getValues,
	}),
}));

let root: Root;
let suggestion: ReturnType<typeof useCategorySuggestion>;
const TestHook = () => {
	suggestion = useCategorySuggestion({
		currentCategoryId: mocks.values.categoryId,
		currentMemoId: mocks.currentMemoId,
		firstSavedMemoId: mocks.firstSavedMemoId,
		isFirstSavedMemoReady: mocks.isFirstSavedMemoReady,
		siblingCategoryId: mocks.siblingCategoryId,
		onCategorySelect: mocks.onSelect,
		onAiCategoryApplied: mocks.onAiApplied,
	});
	return null;
};
const render = async () => {
	await act(async () => root.render(createElement(TestHook)));
};
const jevSuggestion = {
	categoryName: "개발",
	isExisting: true,
	existingCategoryId: 7,
	confidence: 0.2,
	source: "jev",
} as const;

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	mocks.values.categoryId = null;
	mocks.values.memo = "첫 메모";
	mocks.categories = [{ id: 7, name: "개발" }];
	mocks.currentMemoId = 1;
	mocks.firstSavedMemoId = null;
	mocks.isFirstSavedMemoReady = false;
	mocks.siblingCategoryId = null;
	mocks.tab = { url: "https://example.com/a", title: "Article" };
	mocks.request.mockReset();
	mocks.captureException.mockReset();
	clearAiLock();
	mocks.trackEvent.mockReset();
	mocks.toast.mockReset();
	mocks.getTabInfo.mockReset().mockImplementation(async () => mocks.tab);
	mocks.getValues
		.mockReset()
		.mockImplementation((key: "categoryId" | "memo") => mocks.values[key]);
	mocks.onAiApplied.mockReset();
	mocks.onSelect.mockReset().mockImplementation((categoryId: number | null) => {
		mocks.values.categoryId = categoryId;
	});
	document.body.innerHTML = "<div id='root'></div>";
	root = createRoot(document.getElementById("root") as HTMLElement);
});

afterEach(async () => {
	await act(async () => root.unmount());
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("낮은 확신도의 Jev 선택도 자동 적용 없이 제안하고 수락 시 적용한다", async () => {
	mocks.request.mockResolvedValue(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	expect(suggestion.suggestion?.categoryName).toBe("개발");
	expect(mocks.onSelect).not.toHaveBeenCalled();
	expect(mocks.trackEvent).toHaveBeenCalledWith({
		name: "category_suggestion_show",
		params: { source: "jev", is_new_category: false },
	});
	await act(async () => suggestion.acceptSuggestion("click"));
	expect(mocks.onSelect).toHaveBeenCalledWith(7, "ai");
	expect(mocks.trackEvent).toHaveBeenCalledWith({
		name: "category_suggestion_apply",
		params: { source: "jev", is_new_category: false, trigger: "click" },
	});
});

it("첫 저장이 반영되면 현재 메모로 한 번 추천한다", async () => {
	mocks.request.mockResolvedValue(null);
	mocks.currentMemoId = null;
	await render();
	expect(mocks.request).not.toHaveBeenCalled();
	mocks.currentMemoId = 42;
	mocks.firstSavedMemoId = 42;
	mocks.isFirstSavedMemoReady = true;
	await render();
	expect(mocks.request).toHaveBeenCalledTimes(1);
	expect(mocks.request.mock.calls[0][0].memoText).toBe("첫 메모");
	await render();
	expect(mocks.request).toHaveBeenCalledTimes(1);
});

it("첫 저장 후 카테고리 조회가 완료되면 추천을 시작한다", async () => {
	mocks.request.mockResolvedValue(jevSuggestion);
	mocks.categories = undefined;
	mocks.currentMemoId = 42;
	mocks.firstSavedMemoId = 42;
	mocks.isFirstSavedMemoReady = true;
	await render();
	expect(mocks.request).not.toHaveBeenCalled();

	mocks.categories = [{ id: 7, name: "개발" }];
	await render();
	expect(mocks.request).toHaveBeenCalledTimes(1);
	expect(suggestion.suggestion?.existingCategoryId).toBe(7);
});

it("첫 저장 전에 기존 입력 경로가 추천했으면 중복 요청하지 않는다", async () => {
	mocks.request.mockResolvedValue(null);
	mocks.currentMemoId = 42;
	await render();
	await act(async () => suggestion.triggerSuggestion("추가 입력"));
	mocks.firstSavedMemoId = 42;
	mocks.isFirstSavedMemoReady = true;
	await render();
	expect(mocks.request).toHaveBeenCalledTimes(1);
});

it("카테고리 없음·빈 응답·목록 밖 선택은 제안하지 않는다", async () => {
	mocks.categories = [];
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	expect(mocks.request).not.toHaveBeenCalled();
	mocks.categories = [{ id: 7, name: "개발" }];
	await render();
	const responses = [
		null,
		{ ...jevSuggestion, existingCategoryId: 8 },
		{ ...jevSuggestion, isExisting: false },
	];
	for (const [index, response] of responses.entries()) {
		mocks.tab = { url: `https://example.com/${index}`, title: "Article" };
		mocks.currentMemoId = index + 10;
		mocks.request.mockResolvedValueOnce(response);
		await render();
		await act(async () => suggestion.triggerSuggestion("memo"));
		expect(suggestion.suggestion).toBeNull();
		expect(mocks.request).toHaveBeenCalledTimes(index + 1);
	}
});

it("유효한 추천이 없던 URL은 같은 URL에서 다시 요청하지 않는다", async () => {
	mocks.request.mockResolvedValue(null);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => suggestion.triggerSuggestion("memo updated"));
	expect(mocks.request).toHaveBeenCalledTimes(1);
});

it("요청이 예외로 실패한 URL은 다시 요청하지 않는다", async () => {
	mocks.request.mockRejectedValue(new Error("timeout"));
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => suggestion.triggerSuggestion("memo updated"));
	expect(mocks.request).toHaveBeenCalledTimes(1);
});

it("AbortError로 끝난 요청은 실패로 기록하지 않아 다시 요청한다", async () => {
	const abortError = new Error("aborted");
	abortError.name = "AbortError";
	mocks.request.mockRejectedValueOnce(abortError);
	mocks.request.mockResolvedValueOnce(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => suggestion.triggerSuggestion("memo updated"));
	expect(mocks.request).toHaveBeenCalledTimes(2);
});

it("실패한 URL과 다른 URL로 이동하면 다시 요청한다", async () => {
	mocks.request.mockResolvedValue(null);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	mocks.tab = { url: "https://example.com/b", title: "Another article" };
	mocks.currentMemoId = 2;
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	expect(mocks.request).toHaveBeenCalledTimes(2);
});

it("유효한 추천을 받지 못한 메모는 URL이 바뀌어도 다시 요청하지 않는다", async () => {
	mocks.request.mockResolvedValue(null);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	mocks.tab = { url: "https://example.com/b", title: "Another article" };
	await render();
	await act(async () => suggestion.triggerSuggestion("memo updated"));
	expect(mocks.request).toHaveBeenCalledTimes(1);
	expect(suggestion.isLoading).toBe(false);
});

it("해시가 붙은 페이지에서도 응답을 버리지 않고 실패하면 다시 요청하지 않는다", async () => {
	mocks.tab = { url: "https://example.com/a#section", title: "Article" };
	mocks.getTabInfo.mockImplementation(async () => ({
		...mocks.tab,
		url: "https://example.com/a",
	}));
	mocks.request.mockResolvedValueOnce(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	expect(suggestion.suggestion?.categoryName).toBe("개발");

	await act(async () => suggestion.dismissSuggestion());
	mocks.currentMemoId = 2;
	mocks.tab = { url: "https://example.com/c#top", title: "Other" };
	mocks.getTabInfo.mockImplementation(async () => ({
		...mocks.tab,
		url: "https://example.com/c",
	}));
	mocks.request.mockResolvedValue(null);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => suggestion.triggerSuggestion("memo updated"));
	await act(async () => suggestion.triggerSuggestion("memo updated again"));
	expect(mocks.request).toHaveBeenCalledTimes(2);
});

it("다른 페이지로 이동한 뒤 이전 제안을 수락하지 않는다", async () => {
	mocks.request.mockResolvedValue(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	mocks.tab = { url: "https://example.com/b", title: "Another article" };
	await act(async () => suggestion.acceptSuggestion("click"));
	expect(suggestion.suggestion).toBeNull();
	expect(mocks.onSelect).not.toHaveBeenCalled();
});

it("수락 중 페이지 정보 조회가 실패하면 제안을 유지하고 오류를 알린다", async () => {
	mocks.request.mockResolvedValue(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	mocks.getTabInfo.mockRejectedValueOnce(new Error("tab unavailable"));
	await act(async () => suggestion.acceptSuggestion("click"));
	expect(suggestion.suggestion?.existingCategoryId).toBe(7);
	expect(mocks.onSelect).not.toHaveBeenCalled();
	expect(mocks.toast).toHaveBeenCalledWith({
		title: "category_suggestion_apply_failed",
	});
});

it("거절한 URL은 다시 추천하지 않고 Jev 거절 이벤트를 남긴다", async () => {
	mocks.request.mockResolvedValue(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => suggestion.dismissSuggestion());
	await act(async () => suggestion.triggerSuggestion("memo updated"));
	expect(mocks.request).toHaveBeenCalledTimes(1);
	expect(mocks.trackEvent).toHaveBeenCalledWith({
		name: "category_suggestion_dismiss",
		params: { source: "jev", is_new_category: false },
	});
});

it("제안을 받은 뒤 메모가 바뀌면 이전 메모의 제안을 지운다", async () => {
	mocks.request.mockResolvedValue(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	expect(suggestion.suggestion?.existingCategoryId).toBe(7);
	mocks.currentMemoId = 2;
	await render();
	expect(suggestion.suggestion).toBeNull();
});

it("카테고리를 적용했다가 제거하면 추가 입력에 다시 추천한다", async () => {
	mocks.request.mockResolvedValue(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => suggestion.acceptSuggestion("click"));
	await render();
	mocks.values.categoryId = null;
	await render();
	await act(async () => suggestion.triggerSuggestion("memo updated"));
	expect(mocks.request).toHaveBeenCalledTimes(2);
	expect(suggestion.suggestion?.existingCategoryId).toBe(7);
});

it("사용자가 결정하기 전에는 제안이 15초 뒤에도 유지된다", async () => {
	mocks.request.mockResolvedValue(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => vi.advanceTimersByTimeAsync(30000));
	expect(suggestion.suggestion?.existingCategoryId).toBe(7);
	expect(mocks.trackEvent).not.toHaveBeenCalledWith({
		name: "category_suggestion_dismiss",
		params: { source: "jev", is_new_category: false },
	});
});

it("형제 메모의 카테고리가 있으면 OpenAI 없이 same_page로 제안하고 수락 시 적용한다", async () => {
	mocks.siblingCategoryId = 7;
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	expect(mocks.request).not.toHaveBeenCalled();
	expect(suggestion.suggestion?.source).toBe("same_page");
	expect(suggestion.suggestion?.categoryName).toBe("개발");
	expect(mocks.trackEvent).toHaveBeenCalledWith({
		name: "category_suggestion_show",
		params: { source: "same_page", is_new_category: false },
	});
	expect(mocks.onSelect).not.toHaveBeenCalled();
	await act(async () => suggestion.acceptSuggestion("click"));
	expect(mocks.onSelect).toHaveBeenCalledWith(7, "ai");
	expect(mocks.trackEvent).toHaveBeenCalledWith({
		name: "category_suggestion_apply",
		params: { source: "same_page", is_new_category: false, trigger: "click" },
	});
});

it("첫 저장 직후에도 형제 카테고리가 있으면 OpenAI를 부르지 않는다", async () => {
	mocks.siblingCategoryId = 7;
	mocks.currentMemoId = 42;
	mocks.firstSavedMemoId = 42;
	mocks.isFirstSavedMemoReady = true;
	await render();
	expect(mocks.request).not.toHaveBeenCalled();
	expect(suggestion.suggestion?.source).toBe("same_page");
});

it("형제 카테고리 제안을 거절하면 same_page 거절 이벤트를 남긴다", async () => {
	mocks.siblingCategoryId = 7;
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => suggestion.dismissSuggestion());
	expect(mocks.trackEvent).toHaveBeenCalledWith({
		name: "category_suggestion_dismiss",
		params: { source: "same_page", is_new_category: false },
	});
});

it("형제 카테고리가 사용자 카테고리 목록에 없으면 기존대로 OpenAI에 묻는다", async () => {
	mocks.siblingCategoryId = 99;
	mocks.request.mockResolvedValue(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	expect(mocks.request).toHaveBeenCalledTimes(1);
	expect(suggestion.suggestion?.source).toBe("jev");
});

it("무료 체험 소진은 오류 보고 없이 조용히 건너뛰고 풀릴 때까지 요청하지 않는다", async () => {
	mocks.request.mockRejectedValue(
		new AiRequestError(403, {
			code: "PAYMENT_REQUIRED",
			reason: "trial_exhausted",
			resetAt: "2099-01-01T00:00:00+09:00",
		}),
	);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));

	expect(getAiLock()?.reason).toBe("trialExhausted");
	expect(suggestion.suggestion).toBeNull();
	expect(mocks.captureException).not.toHaveBeenCalled();
	expect(mocks.toast).not.toHaveBeenCalled();

	// 다른 URL·다른 메모여도 잠겨 있는 동안은 서버를 부르지 않는다.
	mocks.tab = { url: "https://example.com/b", title: "Other" };
	mocks.currentMemoId = 2;
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	expect(mocks.request).toHaveBeenCalledTimes(1);

	// 잠금이 풀리면 같은 메모도 다시 시도할 수 있다.
	clearAiLock();
	mocks.request.mockResolvedValue(jevSuggestion);
	await act(async () => suggestion.triggerSuggestion("memo"));
	expect(mocks.request).toHaveBeenCalledTimes(2);
});

it("한도와 무관한 요청 예외는 계속 오류로 보고한다", async () => {
	mocks.request.mockRejectedValue(new Error("boom"));
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));

	expect(mocks.captureException).toHaveBeenCalledTimes(1);
	expect(getAiLock()).toBeNull();
});

it("Jev 제안을 수락하면 AI가 정한 카테고리로 알린다", async () => {
	mocks.request.mockResolvedValue(jevSuggestion);
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => suggestion.acceptSuggestion("click"));

	expect(mocks.onAiApplied).toHaveBeenCalledWith(7, "개발");
});

it("같은 페이지 다른 메모에서 가져온 제안은 AI가 정한 것으로 표시하지 않는다", async () => {
	mocks.siblingCategoryId = 7;
	await render();
	await act(async () => suggestion.triggerSuggestion("memo"));
	await act(async () => suggestion.acceptSuggestion("click"));

	expect(mocks.onSelect).toHaveBeenCalledWith(7, "ai");
	expect(mocks.onAiApplied).not.toHaveBeenCalled();
});
