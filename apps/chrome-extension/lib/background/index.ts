import { handleEditHighlight } from "./editHighlight";
import { handleCreateHighlight } from "./createHighlight";
import { handleCreateMemo } from "./createMemo";
import {
	handleCreateHighlightMemo,
	handleGetHighlightMemoLinks,
} from "./highlightMemo";
import { handleGetGuestPageMemos } from "./getGuestPageMemos";
import { handleGetPendingGuestCount } from "./getPendingGuestCount";
import { handleFocusHighlight, notifyHighlightChange } from "./highlightPanel";
import { notifyQuietly } from "./notifyQuietly";
import { handleOpenSidePanelFromWeb } from "./openSidePanelFromWeb";
import "webextension-polyfill";

import { CONFIG } from "@web-memo/env";
import { EXTERNAL_LINK } from "@web-memo/shared/constants";
import {
	ChromeSyncStorage,
	STORAGE_KEYS,
} from "@web-memo/shared/modules/chrome-storage";
import { bridge } from "@web-memo/shared/modules/extension-bridge";
import {
	HighlightService,
	LocalHighlightService,
	normalizeUrl,
} from "@web-memo/shared/utils";
import { I18n, Tab } from "@web-memo/shared/utils/extension";
import { initSentry } from "@web-memo/shared/utils";
import { analytics } from "@web-memo/shared/modules/analytics";
import { configurePanelBehavior } from "./configurePanelBehavior";
import { openInstallGuideTab } from "./openInstallGuideTab";
import { registerUninstallUrl } from "./registerUninstallUrl";
import { reportBackgroundError } from "./reportBackgroundError";
import { getAuthenticatedClient } from "./supabaseAuth";

void initSentry();

// 확장 프로그램이 설치되었을 때 옵션을 초기화한다.
chrome.runtime.onInstalled.addListener(async (details) => {
	// 퍼널의 출발점입니다. 설치 대비 사이드패널 사용, 가입 전환을 여기서부터 셉니다.
	// onInstalled는 업데이트에도 발화하므로 신규 설치만 셉니다. 거르지 않으면 배포 때마다
	// 기존 사용자 전원이 설치 이벤트를 보내 GA 활성 사용자가 부풀려집니다.
	// await로 붙잡아야 합니다. service worker는 할 일이 없으면 곧바로 종료되어,
	// 전송이 끝나기 전에 워커가 죽으면 이벤트가 조용히 사라집니다.
	if (details.reason === chrome.runtime.OnInstalledReason.INSTALL) {
		try {
			await analytics.trackEvent({ name: "extension_installed" });
		} catch (error) {
			// 계측 실패가 패널 설정·언어 초기화·설치 탭을 막으면 안 되므로 삼킵니다.
			console.warn(
				"[analytics] extension_installed 전송에 실패했습니다.",
				error,
			);
		}
	}

	let stage = "configure_panel";
	try {
		await configurePanelBehavior();
		stage = "language_get";
		let language: string | undefined;
		try {
			language = await ChromeSyncStorage.get<string | undefined>(
				STORAGE_KEYS.language,
			);
		} catch (error) {
			if (
				error instanceof Error &&
				error.cause instanceof Error &&
				error.cause.message === "The browser is shutting down."
			)
				return;
			throw error;
		}
		const uiLanguage = I18n.getUILanguage();
		if (!language) {
			stage = "language_set";
			await ChromeSyncStorage.set(STORAGE_KEYS.language, uiLanguage);
		}

		// 처음 설치했을 때만 로그인 전 가이드를 엽니다. 업데이트에서는 열지 않습니다.
		if (details.reason === chrome.runtime.OnInstalledReason.INSTALL) {
			stage = "install_guide";
			await openInstallGuideTab();
		}
	} catch (error) {
		reportBackgroundError({
			error,
			feature: "extension",
			operation: "initialize",
			stage,
		});
	}
});

// 서비스 워커가 뜰 때마다 등록해 누락을 막습니다. 실패해도 다른 초기화는 계속합니다.
void registerUninstallUrl();

// 확장 프로그램이 설치되었을 때 contextMenus를 설정한다.
const CONTEXT_MENU_ID_CHECK_MEMO = "CONTEXT_MENU_ID_CHECK_MEMO";
const CONTEXT_MENU_ID_SHOW_GUIDE = "CONTEXT_MENU_ID_SHOW_GUIDE";
chrome.runtime.onInstalled.addListener(() => {
	chrome.contextMenus.create({
		title: I18n.get("context_menus_check_memo"),
		id: CONTEXT_MENU_ID_CHECK_MEMO,
		contexts: ["all"],
	});
	chrome.contextMenus.create({
		title: I18n.get("context_menus_show_guide"),
		id: CONTEXT_MENU_ID_SHOW_GUIDE,
		contexts: ["all"],
	});
});

// contextMenus 각 항목을 누를 때 해당하는 페이지로 이동한다.
if (chrome.contextMenus)
	chrome.contextMenus.onClicked.addListener(async (item) => {
		switch (item.menuItemId) {
			case CONTEXT_MENU_ID_CHECK_MEMO:
				analytics.trackEvent({
					name: "open_web_from_extension",
					params: { from: "context_menu" },
				});
				await Tab.create({ url: `${CONFIG.webUrl}/memos` });
				break;
			case CONTEXT_MENU_ID_SHOW_GUIDE:
				analytics.trackEvent({
					name: "guide_open",
					params: { from: "context_menu" },
				});
				if (I18n.getUILanguage() === "ko")
					Tab.create({ url: EXTERNAL_LINK.notionGuideKo });
				else Tab.create({ url: EXTERNAL_LINK.notionGuideEn });
				break;
		}
	});

chrome.tabs.onActivated.addListener(async () => {
	// 활성화된 탭이 변경되었을 때 사이드 패널을 업데이트한다.
	void notifyQuietly(() => bridge.request.UPDATE_SIDE_PANEL());
});
chrome.tabs.onUpdated.addListener(async (_tabId, changeInfo, tab) => {
	if (
		!tab.active ||
		!("url" in changeInfo ||
			"status" in changeInfo ||
			"title" in changeInfo ||
			"favIconUrl" in changeInfo)
	)
		return;
	// 페이지를 이동했을 때 사이드 패널을 업데이트한다.
	void notifyQuietly(() => bridge.request.UPDATE_SIDE_PANEL());
});

// content-ui에서 메시지를 전달받아 사이드 패널을 연다.
bridge.handle.OPEN_SIDE_PANEL((_, sender, sendResponse) => {
	if (sender.tab?.windowId === undefined) {
		sendResponse({ success: false });
		return false;
	}
	try {
		chrome.sidePanel.open({ windowId: sender.tab.windowId }).then(
			() => sendResponse({ success: true }),
			() => sendResponse({ success: false }),
		);
		return true;
	} catch {
		sendResponse({ success: false });
		return false;
	}
});

bridge.handle.OPEN_SIDE_PANEL_FROM_WEB(handleOpenSidePanelFromWeb);

// 웹이 로그아웃 전에 계정으로 옮기지 못한 메모 개수를 묻는다.
bridge.handle.GET_PENDING_GUEST_COUNT(async (_, sender, sendResponse) => {
	sendResponse(await handleGetPendingGuestCount(sender));
});

// 설치 가이드가 로그인 전에 이 기기에 저장된 현재 페이지의 메모를 묻는다.
bridge.handle.GET_GUEST_PAGE_MEMOS(async (payload, sender, sendResponse) => {
	sendResponse(await handleGetGuestPageMemos(payload, sender));
});

bridge.handle.FOCUS_HIGHLIGHT(async (payload, sender, sendResponse) => {
	sendResponse(await handleFocusHighlight(payload, sender));
});

bridge.handle.GET_EXTENSION_MANIFEST((_, __, sendResponse) => {
	sendResponse(chrome.runtime.getManifest());
});

bridge.handle.GET_TABS(async (_, __, sendResponse) => {
	const tabs = await Tab.get();
	sendResponse(tabs);
});

// content-ui에서 메모 생성 요청을 받아 처리한다.
// 기존 메모가 있으면 내용을 추가하고, 없으면 새로 생성한다.
bridge.handle.CREATE_MEMO(async (payload, _sender, sendResponse) => {
	sendResponse(await handleCreateMemo(payload));
});

bridge.handle.CREATE_MEMO_FROM_HIGHLIGHT(
	async (payload, sender, sendResponse) => {
		sendResponse(await handleCreateHighlightMemo(payload, sender));
	},
);

bridge.handle.GET_HIGHLIGHT_MEMO_LINKS(
	async (payload, sender, sendResponse) => {
		sendResponse(await handleGetHighlightMemoLinks(payload, sender));
	},
);

// content-ui가 현재 페이지의 하이라이트를 조회한다.
// 실패해도 빈 배열을 돌려준다 — 남의 페이지 위에서 조용히 실패해야 한다(설계 §8).
bridge.handle.GET_HIGHLIGHTS_BY_URL(async (payload, _sender, sendResponse) => {
	try {
		// 세션이 없으면 이 기기에 저장된 하이라이트를 돌려준다.
		const supabaseClient = await getAuthenticatedClient();
		const highlightStore = supabaseClient
			? new HighlightService(supabaseClient)
			: new LocalHighlightService();

		// 앱·웹과 같은 기준으로 찾도록 URL을 정규화한다.
		const normalizedUrl = normalizeUrl(payload.url);
		const { data, error } =
			await highlightStore.getHighlightsByUrl(normalizedUrl);

		if (error) {
			sendResponse({ highlights: [] });
			return;
		}

		sendResponse({ highlights: data ?? [] });
	} catch {
		sendResponse({ highlights: [] });
	}
});

/** 선택된 텍스트는 인증된 background에서만 저장한다. */
bridge.handle.CREATE_HIGHLIGHT(async (payload, sender, sendResponse) => {
	const result = await handleCreateHighlight({ payload, sender });
	await notifyHighlightChange(result);
	sendResponse(result);
});

bridge.handle.EDIT_HIGHLIGHT(async (payload, sender, sendResponse) => {
	const result = await handleEditHighlight({ payload, sender });
	await notifyHighlightChange(result);
	sendResponse(result);
});
