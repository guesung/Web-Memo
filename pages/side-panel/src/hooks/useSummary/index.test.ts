// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearAiLock, getAiLock } from "../../utils/aiLock";
import useSummary from ".";

const mocks = vi.hoisted(() => ({
	page: {
		pageKey: "1:https://example.com/first",
		content: "first page",
		category: "others" as const,
		isLoading: false,
		error: "",
	},
	user: { data: { user: { id: "user-1" } } } as
		| { data: { user: { id: string } | null } }
		| undefined,
	authPending: false,
	trackEvent: vi.fn(),
	stream: vi.fn(),
	invalidate: vi.fn(),
}));

vi.mock("../../components/PageContentProvider", () => ({
	usePageContentContext: () => mocks.page,
}));
vi.mock("@web-memo/env", () => ({
	CONFIG: { webUrl: "https://webmemo.test" },
}));
vi.mock("@tanstack/react-query", () => ({
	skipToken: Symbol("skipToken"),
	useQuery: (options: { queryKey: string[] }) => ({
		data:
			options.queryKey[0] === "user"
				? mocks.user
				: {
						auth: {
							getSession: async () => ({
								data: { session: { access_token: "tok" } },
								error: null,
							}),
						},
					},
		isPending: options.queryKey[0] === "user" && mocks.authPending,
	}),
	useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock("@web-memo/shared/hooks", () => ({
	supabaseClientQueryOptions: () => ({ queryKey: ["client"] }),
	userQueryOptions: () => ({ queryFn: vi.fn() }),
}));
vi.mock("@web-memo/shared/constants", () => ({
	QUERY_KEY: { user: () => ["user"] },
}));
vi.mock("@web-memo/shared/modules/analytics", () => ({
	analytics: { trackEvent: mocks.trackEvent },
}));
vi.mock("@web-memo/shared/utils/extension", () => ({
	I18n: { get: (key: string) => key },
}));
vi.mock("@web-memo/shared/utils", () => ({
	isAbortError: (error: unknown) =>
		error instanceof Error && error.name === "AbortError",
}));
vi.mock("../../utils", () => ({ reportPageFeatureError: vi.fn() }));
vi.mock("./util", () => ({
	getSummaryPrompt: async () => [{ role: "user", content: "first page" }],
	processStreamingResponse: mocks.stream,
}));

let root: Root;
let summary: ReturnType<typeof useSummary>;
const Probe = () => {
	summary = useSummary();
	return null;
};
const render = async () => {
	await act(async () => root.render(createElement(Probe)));
};

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	mocks.page = {
		pageKey: "1:https://example.com/first",
		content: "first page",
		category: "others",
		isLoading: false,
		error: "",
	};
	mocks.user = { data: { user: { id: "user-1" } } };
	mocks.authPending = false;
	mocks.trackEvent.mockReset();
	mocks.stream.mockReset();
	mocks.invalidate.mockReset();
	clearAiLock();
	document.body.innerHTML = '<div id="root"></div>';
	root = createRoot(document.getElementById("root") as HTMLElement);
});

afterEach(async () => {
	await act(async () => root.unmount());
	vi.unstubAllGlobals();
});

it("인증 확인 전에는 요약 요청을 보내지 않는다", async () => {
	mocks.user = undefined;
	mocks.authPending = true;
	const fetchMock = vi.fn();
	vi.stubGlobal("fetch", fetchMock);
	await render();
	expect(summary.isAuthPending).toBe(true);
	await act(async () => summary.generateSummary("disclosure"));
	expect(summary.hasRequestedSummary).toBe(false);
	expect(fetchMock).not.toHaveBeenCalled();
	expect(mocks.trackEvent).not.toHaveBeenCalled();
});

it("중복 클릭을 막고 페이지 변경 후 이전 스트림 조각을 무시한다", async () => {
	let onChunk!: (content: string) => void;
	let resolveStream!: () => void;
	mocks.stream.mockImplementation(
		(_response: Response, callback: (content: string) => void) => {
			onChunk = callback;
			return new Promise<void>((resolve) => {
				resolveStream = resolve;
			});
		},
	);
	const fetchMock = vi.fn().mockResolvedValue({ ok: true });
	vi.stubGlobal("fetch", fetchMock);
	await render();
	let request!: Promise<void>;
	await act(async () => {
		request = summary.generateSummary("disclosure");
		void summary.generateSummary("disclosure");
		await Promise.resolve();
	});
	expect(fetchMock).toHaveBeenCalledTimes(1);
	expect(summary.hasRequestedSummary).toBe(true);
	expect(mocks.trackEvent).toHaveBeenCalledWith({
		name: "summary_run",
		params: { source: "disclosure" },
	});
	expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);

	await act(async () => onChunk("current"));
	expect(summary.summary).toBe("current");
	mocks.page = { ...mocks.page, pageKey: "2:https://example.com/second" };
	await render();
	expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
	await act(async () => onChunk("old"));
	expect(summary.summary).toBe("");
	expect(summary.hasRequestedSummary).toBe(false);
	await act(async () => resolveStream());
	await request;
});

it("완료된 요약은 A→B→A 이동 후 다시 나타나지 않는다", async () => {
	mocks.stream.mockImplementation(
		async (_response: Response, onChunk: (content: string) => void) => {
			onChunk("A summary");
		},
	);
	vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
	await render();
	await act(async () => summary.generateSummary("empty_state"));
	expect(summary.summary).toBe("A summary");

	mocks.page = { ...mocks.page, pageKey: "2:https://example.com/second" };
	await render();
	expect(summary.summary).toBe("");
	mocks.page = { ...mocks.page, pageKey: "1:https://example.com/first" };
	await render();
	expect(summary.summary).toBe("");
	expect(summary.isSummaryLoading).toBe(false);
});

it("요약 요청에 로그인 세션의 Bearer 토큰을 붙이고 끝나면 구독 상태를 다시 읽는다", async () => {
	mocks.stream.mockImplementation(async () => {});
	const fetchMock = vi.fn().mockResolvedValue({ ok: true });
	vi.stubGlobal("fetch", fetchMock);
	await render();
	await act(async () => summary.generateSummary("empty_state"));

	const init = fetchMock.mock.calls[0][1] as RequestInit;
	expect(fetchMock.mock.calls[0][0]).toBe("https://webmemo.test/api/openai");
	expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tok");
	expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["billing"] });
});

it("무료 체험 소진(403)이면 잠그고 같은 요청을 다시 보내지 않는다", async () => {
	const fetchMock = vi.fn().mockResolvedValue({
		ok: false,
		status: 403,
		json: async () => ({
			code: "PAYMENT_REQUIRED",
			reason: "trial_exhausted",
			resetAt: "2099-01-01T00:00:00+09:00",
		}),
	});
	vi.stubGlobal("fetch", fetchMock);
	await render();
	await act(async () => summary.generateSummary("empty_state"));

	expect(getAiLock()?.reason).toBe("trialExhausted");
	expect(summary.errorMessage).toBe("");
	expect(summary.isSigninRequired).toBe(false);

	await act(async () => summary.generateSummary("empty_state"));
	expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("세션 만료(401)는 오류 문구 대신 로그인 폴백을 가리킨다", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue({
			ok: false,
			status: 401,
			json: async () => ({ code: "UNAUTHENTICATED" }),
		}),
	);
	await render();
	await act(async () => summary.generateSummary("empty_state"));

	expect(summary.isSigninRequired).toBe(true);
	expect(summary.errorMessage).toBe("");
	expect(getAiLock()).toBeNull();
});

it("동시 요청 제한(429 AI_BUSY)은 잠그지 않고 잠시 후 다시 시도 문구를 보인다", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue({
			ok: false,
			status: 429,
			json: async () => ({ code: "AI_BUSY" }),
		}),
	);
	await render();
	await act(async () => summary.generateSummary("empty_state"));

	expect(summary.errorMessage).toBe("ai_error_busy");
	expect(getAiLock()).toBeNull();
});
