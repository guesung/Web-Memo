/**
 * 확장 프로그램의 저장소 키.
 * @description pastMemoDismissedUrls와 loginMarker는 chrome.storage.local에 두고(loginMarker는 이 기기의 로그인 풀림 진단용이라 동기화하지 않는다), 나머지는 동기화 저장소(ChromeSyncStorage)에 둔다.
 */
export const STORAGE_KEYS = {
	youtubePrompts: "youtubePrompts",
	webPrompts: "webPrompts",
	language: "language",
	theme: "theme",
	tabHeight: "tabHeight",
	memoFieldRatios: "memoFieldRatios",
	chatMessages: "chatMessages",
	impressionSectionEnabled: "impressionSectionEnabled",
	actionItemSectionEnabled: "actionItemSectionEnabled",
	highlightBubbleEnabled: "highlightBubbleEnabled",
	highlightBubblePosition: "highlightBubblePosition",
	highlightDisabledSites: "highlightDisabledSites",
	highlightIntroSeen: "highlightIntroSeen",
	highlightEditHintSeen: "highlightEditHintSeen",
	dismissedNoticeIds: "dismissedNoticeIds",
	pastMemoDismissedUrls: "pastMemoDismissedUrls",
	reviewPrompt: "reviewPrompt",
	loginMarker: "loginMarker",
} as const;
