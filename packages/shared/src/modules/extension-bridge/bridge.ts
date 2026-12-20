import { createBridge, defineMessage } from "./createBridge";
import type {
	CreateHighlightMemoPayload,
	CreateHighlightMemoResponse,
	CreateMemoPayload,
	CreateMemoResponse,
	GetHighlightMemoLinksResponse,
	GetHighlightsByUrlPayload,
	GetHighlightsByUrlResponse,
	IFCreateHighlightPayload,
	IFEditHighlightPayload,
	IFGuestPageMemosPayload,
	IFGuestPageMemosResponse,
	IFPendingGuestCountResponse,
	IFSettingUpdatedPayload,
	IFSyncLoginStatusPayload,
	PageContentResponse,
	TCreateHighlightResponse,
	TEditHighlightResponse,
} from "./types";

/** 확장 UI와 background 사이의 타입 지정 메시지 계약. */
export const bridge = createBridge({
	GET_SIDE_PANEL_OPEN: defineMessage<void, boolean>("toExtension"),
	OPEN_SIDE_PANEL_FROM_WEB: defineMessage<void, { success: boolean }>(
		"toExtension",
	),
	OPEN_SIDE_PANEL: defineMessage<void, { success: boolean }>("internal"),
	GET_TABS: defineMessage<void, chrome.tabs.Tab>("internal"),
	PAGE_CONTENT: defineMessage<void, PageContentResponse>("toTab"),
	YOUTUBE_TRANSCRIPT: defineMessage<void, string>("toTab"),
	REFETCH_THE_MEMO_LIST_FROM_EXTENSION: defineMessage<void, void>("internal"),
	REFETCH_THE_MEMO_LIST_FROM_WEB: defineMessage<void, void>("toExtension"),
	UPDATE_SIDE_PANEL: defineMessage<void, void>("internal"),
	HIGHLIGHTS_CHANGED: defineMessage<{ pageKey: string }, void>("internal"),
	FOCUS_HIGHLIGHT: defineMessage<
		{ tabId: number; pageKey: string; id: number },
		{ success: boolean }
	>("internal"),
	SCROLL_TO_HIGHLIGHT: defineMessage<
		{ pageKey: string; id: number },
		{ success: boolean }
	>("toTab"),
	SETTING_UPDATED: defineMessage<IFSettingUpdatedPayload, void>("internal"),
	SETTING_UPDATED_FROM_WEB: defineMessage<void, void>("toExtension"),
	GET_EXTENSION_MANIFEST: defineMessage<void, chrome.runtime.Manifest>(
		"toExtension",
	),
	/** 웹의 로그인 상태가 바뀌었다는 신호. 구버전 웹은 payload 없이 보내므로 수신 쪽은 `undefined`도 받는다. */
	SYNC_LOGIN_STATUS: defineMessage<IFSyncLoginStatusPayload, void>(
		"toExtension",
	),
	/** 웹 로그아웃 전에 이 기기에 계정으로 옮기지 못한 메모가 몇 개인지 묻는다. */
	GET_PENDING_GUEST_COUNT: defineMessage<void, IFPendingGuestCountResponse>(
		"toExtension",
	),
	/** 설치 가이드가 로그인 전에 이 기기에 저장된 현재 페이지의 메모를 묻는다. */
	GET_GUEST_PAGE_MEMOS: defineMessage<
		IFGuestPageMemosPayload,
		IFGuestPageMemosResponse
	>("toExtension"),
	CREATE_HIGHLIGHT: defineMessage<
		IFCreateHighlightPayload,
		TCreateHighlightResponse
	>("internal"),
	EDIT_HIGHLIGHT: defineMessage<IFEditHighlightPayload, TEditHighlightResponse>(
		"internal",
	),
	CREATE_MEMO: defineMessage<CreateMemoPayload, CreateMemoResponse>("internal"),
	CREATE_MEMO_FROM_HIGHLIGHT: defineMessage<
		CreateHighlightMemoPayload,
		CreateHighlightMemoResponse
	>("internal"),
	GET_HIGHLIGHT_MEMO_LINKS: defineMessage<
		{ highlightIds: number[] },
		GetHighlightMemoLinksResponse
	>("internal"),
	GET_HIGHLIGHTS_BY_URL: defineMessage<
		GetHighlightsByUrlPayload,
		GetHighlightsByUrlResponse
	>("internal"),
});

/** 확장 내부 메시지 API 타입. */
export type Bridge = typeof bridge;
