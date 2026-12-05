import type { CONFIG } from "@web-memo/env";
import type { HighlightColor } from "../../constants/Highlight";
import type { TBlogId, TBlogReadingSort } from "../../types/blogReading";
import type { ExportFormat } from "../../utils/Export";

declare global {
	interface Window {
		gtag: {
			(command: "event", action: string, parameters: IFGa4EventParams): void;
			/** 이후 모든 요청에 실을 값. 로그아웃은 null로 지웁니다. */
			(command: "set", parameters: { user_id: string | null }): void;
		};
	}
}

/** 이벤트 분류. GA4의 event_category로 전송됩니다. */
export type TEventCategory = "engagement" | "core_action";

/** 실제 클라우드 저장을 시도한 확장 경로. */
export type TMemoSaveSource = "side_panel" | "offline_sync";

/**
 * GA4로 실제 전송되는 파라미터.
 * @description 호출부가 넘긴 이벤트별 파라미터에 전송 계층이 공통 파라미터를 얹은 결과입니다.
 */
export interface IFGa4EventParams {
	event_category: TEventCategory;
	engagement_time_msec: number;
	/** 어느 빌드 환경에서 발생한 이벤트인지. staging 트래픽을 운영 지표에서 걸러내는 기준입니다. */
	build_env: (typeof CONFIG)["buildEnv"];
	/** staging에서만 붙습니다. GA4 DebugView에 실시간으로 표시됩니다. */
	debug_mode?: true;
	user_id?: string;
	session_id?: string;
	/** 확장에서만 실립니다. 배포 전후를 가르는 기준이라 웹 이벤트에는 키 자체가 없습니다. */
	extension_version?: string;
	[key: string]: unknown;
}

/**
 * 구독을 권하는 잠금·한도 안내의 종류.
 * @description memo_limit은 무료 저장 한도, ai_trial_exhausted는 AI 무료 체험 소진,
 * ai_payment_required는 AI가 구독을 요구하는 경우입니다.
 */
export type TPaywallGate =
	| "memo_limit"
	| "ai_trial_exhausted"
	| "ai_payment_required";

/**
 * 요약 실행을 시작한 자리.
 * @description disclosure는 사이드 패널 진입 행, empty_state는 빈 상태의 수동 실행 버튼입니다.
 * tab_trigger는 이전 탭 아이콘 재생성 버튼의 과거 이벤트와 호환하기 위해 남깁니다.
 */
export type TSummaryRunSource = "empty_state" | "tab_trigger" | "disclosure";

/**
 * 메모 카테고리를 바꾼 경로.
 * @description button은 사이드 패널의 칩·배지·해제 버튼, hash는 본문의 # 입력, ai는 AI 추천 자동
 * 적용, shortcut은 카테고리 팝업에서 Alt/Option+숫자로 고른 경우입니다(팝업을 연 경로와 무관).
 * "사람들이 #을 모른다"는 가정과 번호 단축키 사용 여부를 확인하려고 경로별 비율을 봅니다.
 */
export type TCategoryChangeSource = "button" | "hash" | "ai" | "shortcut";

/** 카테고리 추천을 수락한 방식. 클릭과 Cmd/Ctrl+Enter 단축키를 구분합니다. */
export type TCategorySuggestionTrigger = "click" | "shortcut";

/**
 * 설치 버튼이 한 페이지 안에서 놓인 자리.
 *
 * @description 같은 페이지에 설치 버튼이 둘 이상이라 출발 경로만으로는 어느 버튼이 눌렸는지
 * 구분되지 않습니다. `extension_install_click`의 `position` 값입니다.
 */
export type TInstallClickPosition =
	| "hero"
	| "recommendation"
	| "final"
	| "install_check_dialog";

/**
 * 추적 가능한 이벤트 전체 목록.
 * @description 이름과 파라미터가 짝지어진 판별 유니온입니다. 로깅은 틀려도 화면이 깨지지 않아
 * 런타임에서 오류를 발견할 수 없으므로, 컴파일이 유일한 안전망입니다. 새 이벤트는 반드시
 * 여기에 멤버를 추가하고 EVENT_CATEGORY에도 분류를 넣어야 합니다.
 */
export type TAnalyticsEvent =
	| { name: "highlight_source_jump" }
	| { name: "highlight_panel_open_result"; params: { is_success: boolean } }
	| {
			name: "introduce_demo_control";
			params: {
				action: "select_step" | "play" | "pause";
				stage: "read" | "shortcut" | "panel" | "write" | "saved";
			};
	  }
	| { name: "side_panel_open" }
	| {
			name: "memo_editor_ready";
			params: { source: "side_panel"; panel_ready_ms?: number };
	  }
	| { name: "memo_content_saved"; params: { source: TMemoSaveSource } }
	| {
			name: "memo_save_result";
			params: {
				is_success: boolean;
				source: TMemoSaveSource;
				reason: "none" | "network" | "server" | "unknown";
			};
	  }
	| { name: "page_view"; params: { page_title: string; page_location: string } }
	| {
			name: "memo_write";
			params: { fields: string; is_new: boolean; source?: "highlight" };
	  }
	| { name: "memo_delete"; params: { memo_count: number } }
	| { name: "summary_run"; params: { source: TSummaryRunSource } }
	| { name: "summary_panel_toggle"; params: { action: "open" | "close" } }
	| { name: "summary_complete"; params: { duration_msec: number } }
	| { name: "chat_message_send" }
	| { name: "tab_change"; params: { tab_name: string } }
	| { name: "setting_change"; params: { setting_keys: string } }
	| { name: "memo_filter"; params: { search_target: string } }
	| { name: "youtube_transcript_extract"; params: { is_success: boolean } }
	| { name: "side_panel_open_click" }
	| { name: "highlight_note_update" }
	| { name: "login"; params: { method: string } }
	| { name: "memo_search"; params: { query_length: number } }
	| {
			name: "memo_open";
			params: { has_search_query: boolean; source?: "highlight" };
	  }
	| { name: "memo_source_open" }
	| { name: "memo_restore"; params: { memo_count: number } }
	| { name: "memo_delete_permanently"; params: { memo_count: number } }
	| { name: "summary_fail"; params: { reason: string } }
	| { name: "chat_fail"; params: { reason: string } }
	| { name: "category_create" }
	| { name: "category_update" }
	| { name: "category_delete" }
	| {
			name: "feedback_submit";
			params: { feedback_type: "general" | "uninstall" };
	  }
	| {
			name: "view_change";
			params: { view: string; layout?: "grid" | "list" | "domain" };
	  }
	| { name: "logout" }
	| { name: "extension_installed" }
	| { name: "extension_uninstall" }
	| { name: "login_start"; params: { method: string } }
	| {
			name: "side_panel_login_click";
			/** 누른 제공자 버튼. 패널에서 고른 로그인 수단입니다 */
			params: { method: "kakao" | "google" };
	  }
	| {
			name: "header_login_click";
			params: {
				/** 언어 접두사를 뺀 출발 경로. 예: "/introduce", "/features/memo" */
				from: string;
			};
	  }
	| {
			name: "header_memos_click";
			params: {
				/** 언어 접두사를 뺀 출발 경로. 예: "/introduce", "/memos/setting" */
				from: string;
			};
	  }
	| { name: "sign_up"; params: { method: string } }
	| {
			name: "memo_status_toggle";
			params: { status: "wish" | "star" | "reading"; enabled: boolean };
	  }
	| {
			name: "memo_category_change";
			params?: { action: "set" | "clear"; source?: TCategoryChangeSource };
	  }
	| {
			name: "memo_plan_change";
			params: {
				action: "set" | "clear";
				/** set일 때만. 오늘(로컬)부터 계획 날짜까지의 일수. 0이면 오늘 */
				days_ahead?: number;
			};
	  }
	| { name: "memo_undo"; params: { action: "wish" | "reading" | "delete" } }
	| {
			name: "category_suggestion_show";
			params: { is_new_category: boolean; source: "jev" | "llm" | "same_page" };
	  }
	| {
			name: "category_suggestion_apply";
			params: {
				is_new_category: boolean;
				source: "jev" | "llm" | "same_page";
				trigger: TCategorySuggestionTrigger;
			};
	  }
	| {
			name: "category_suggestion_dismiss";
			params: { is_new_category: boolean; source: "jev" | "llm" | "same_page" };
	  }
	| {
			name: "extension_install_click";
			params: {
				/** 언어 접두사를 뺀 출발 경로. 예: "/features/memo", "/memos" */
				from: string;
				/** 한 페이지 안에서 누른 버튼의 자리 */
				position: TInstallClickPosition;
			};
	  }
	| { name: "extension_install_dismiss" }
	| {
			name: "open_web_from_extension";
			params: {
				from:
					| "side_panel_memo"
					| "side_panel_toast"
					| "side_panel_category"
					| "context_menu";
			};
	  }
	| { name: "guide_open"; params: { from: "context_menu" } }
	| { name: "guide_choice"; params: { action: "start" | "skip" } }
	| { name: "guide_exit"; params: { step_name: string } }
	| { name: "install_guide_view" }
	/** 확장 백그라운드가 설치 직후 가이드 탭을 연 결과. 광고 차단기에 막히지 않는 경로입니다. */
	| { name: "install_guide_tab_opened"; params: { is_success: boolean } }
	/**
	 * 설치 가이드 페이지가 보낸 1st-party 비컨을 웹 서버가 Measurement Protocol로 옮긴 것.
	 * @description `trackEvent`로 보내지 않습니다. `POST /api/install-guide-load`만 보냅니다.
	 * gtag의 `install_guide_view`와 이중으로 집계되지 않도록 이름을 따로 둡니다.
	 */
	| { name: "install_guide_load" }
	| { name: "install_guide_login_click" }
	| { name: "install_guide_panel_open_click"; params: { is_success: boolean } }
	| { name: "install_guide_memos_click" }
	| { name: "guide_finish" }
	| { name: "extension_setting_change"; params: { keys: string } }
	| { name: "guide_step"; params: { step_name: string } }
	| {
			name: "memo_first_write";
			params?: { source?: "highlight"; page_memo_count?: number };
	  }
	| { name: "export_run"; params: { format: ExportFormat } }
	| { name: "search_no_result"; params: { has_domain_filter: boolean } }
	| {
			name: "memo_sort_change";
			params: {
				sort: "created_at" | "updated_at";
				view: "grid" | "list" | "domain";
			};
	  }
	| {
			name: "memo_domain_filter_change";
			params: {
				action: "select" | "clear";
				source: "popover" | "clear_button" | "empty_state";
				/** 드롭다운에 뜬 도메인 수. 빈 상태에서는 알 수 없어 생략합니다. */
				domain_option_count?: number;
			};
	  }
	| {
			name: "highlight_create";
			params: { color: HighlightColor; has_note: boolean };
	  }
	| {
			name: "highlight_bubble_disable";
			params: {
				scope: "site" | "all";
				/** 소개를 넘기기 전(하이라이트를 만든 적도, 소개를 확인한 적도 없음)에 껐는가 */
				intro_pending: boolean;
				/** 끌 때 선택돼 있던 글자 수. 짧은 선택에도 말풍선이 떠서 거슬리는지 본다 */
				selection_length: number;
			};
	  }
	| { name: "highlight_bubble_dismiss" }
	| {
			name: "highlight_delete";
			params: { source: "web_list" | "extension_page" };
	  }
	| { name: "highlight_edit_open" }
	| { name: "notice_view"; params: { notice_id: number } }
	| {
			name: "notice_return";
			params: { notice_id: number; days_since_view: number };
	  }
	| {
			name: "email_return";
			params: {
				campaign: "weekly_memo_resurface" | "weekly_memo_report";
				/** utm_content 값. 메일 안 클릭 위치(memo_1~memo_3, organize, view_all 등) */
				content: string;
			};
	  }
	| { name: "notice_dismiss"; params: { notice_id: number } }
	| { name: "review_prompt_view"; params: { shown_count: number } }
	| { name: "review_prompt_open"; params: { shown_count: number } }
	| { name: "review_prompt_close"; params: { shown_count: number } }
	| { name: "review_prompt_never"; params: { shown_count: number } }
	| {
			name: "past_memo_show";
			params: { kind: "duplicate" | "related"; source: "rule" | "jev" };
	  }
	| {
			name: "past_memo_open";
			params: { kind: "duplicate" | "related"; source: "rule" | "jev" };
	  }
	| {
			name: "past_memo_expand";
			params: { kind: "related"; source: "jev" };
	  }
	| {
			name: "past_memo_dismiss";
			params: { kind: "duplicate" | "related"; source: "rule" | "jev" };
	  }
	| { name: "past_memo_view_start"; params: { source: "rule" | "jev" } }
	| {
			name: "past_memo_view_result";
			params: {
				source: "rule" | "jev";
				is_success: boolean;
				reason:
					| "displayed"
					| "empty_content"
					| "query_error"
					| "not_found"
					| "cancelled";
				action: "existing" | "recent" | "unknown";
			};
	  }
	| {
			name: "past_memo_reuse";
			params: { source: "rule" | "jev"; action: "source_open" };
	  }
	| {
			name: "memo_offline_queued";
			params: {
				/** 대기열에 넣은 이유. offline은 사전 판단, network_error는 시도 후 실패, already_queued는 같은 메모에 대기 항목이 이미 있던 경우 */
				trigger: "offline" | "network_error" | "already_queued";
				queue_contract_version?: 2;
			};
	  }
	| {
			name: "memo_offline_sync_result";
			params: {
				/**
				 * flush를 부른 계기. mount는 패널 열기, online은 연결 복구, retry_click은 '다시 시도' 클릭,
				 * enqueue는 온라인 상태에서 대기 항목이 막 생겨(이미 대기 중이거나 네트워크 오류 직후) 바로 도는 경우
				 */
				trigger: "mount" | "online" | "retry_click" | "enqueue";
				synced_count: number;
				conflict_count: number;
				has_other_error: boolean;
				queue_contract_version?: 2;
				/** revision별 첫 서버 호출 수. 동일 내용 확인(no-op)도 포함한다. */
				attempted_count?: number;
				network_error_count?: number;
				other_error_count?: number;
				/** 마지막 큐 조회가 실패하면 생략한다. */
				remaining_count?: number;
				ack_latency_sum_ms?: number;
				ack_latency_count?: number;
				no_op_count?: number;
			};
	  }
	| { name: "shortcut_change_click"; params: { is_success: boolean } }
	| {
			name: "blog_subscription_change";
			params: { blog_id: TBlogId; active: boolean };
	  }
	| {
			name: "blog_article_open";
			params: { blog_id: TBlogId; sort: TBlogReadingSort };
	  }
	| {
			name: "blog_article_memo_click";
			params: { blog_id: TBlogId; action: "create" | "view" };
	  }
	| {
			name: "blog_sync_resume_request";
			params: { blog_id: TBlogId; result: "queued" | "running" | "throttled" };
	  }
	| {
			name: "blog_reading_page_move";
			params: {
				direction: "prev" | "next";
				/** 이동 후 쪽 번호. 1부터 */
				page_number: number;
				sort: TBlogReadingSort;
			};
	  }
	| {
			name: "email_unsubscribe";
			params: { result: "ok" | "invalidToken" | "failed" };
	  }
	| {
			name: "memo_candidate_select";
			params: { action: "select" | "new"; candidate_count: number };
	  }
	| { name: "plan_past_section_expand"; params: { past_memo_count: number } }
	| {
			name: "highlight_bubble_position_change";
			params: { position: "above" | "below" };
	  }
	| {
			name: "blog_reading_sort_change";
			params: { sort: TBlogReadingSort };
	  }
	| {
			name: "blog_source_filter_change";
			params: { is_all: boolean };
	  }
	| { name: "paywall_shown"; params: { gate: TPaywallGate } }
	| { name: "subscribe_cta_clicked"; params: { gate: TPaywallGate } }
	| { name: "checkout_started"; params: { entry: "setting" } };

/** 이벤트 이름만 추린 유니온. */
export type TAnalyticsEventName = TAnalyticsEvent["name"];

/**
 * 이벤트별 GA4 분류.
 * @description Record로 선언해 이벤트를 추가하고 여기에 넣지 않으면 컴파일이 실패하게 합니다.
 */
export const EVENT_CATEGORY: Record<TAnalyticsEventName, TEventCategory> = {
	highlight_source_jump: "core_action",
	highlight_panel_open_result: "core_action",
	introduce_demo_control: "engagement",
	side_panel_open: "engagement",
	page_view: "engagement",
	memo_write: "core_action",
	memo_editor_ready: "engagement",
	memo_content_saved: "core_action",
	memo_save_result: "engagement",
	memo_delete: "core_action",
	summary_run: "core_action",
	summary_panel_toggle: "engagement",
	summary_complete: "core_action",
	chat_message_send: "core_action",
	tab_change: "engagement",
	setting_change: "engagement",
	memo_filter: "engagement",
	youtube_transcript_extract: "core_action",
	side_panel_open_click: "engagement",
	highlight_note_update: "core_action",
	login: "core_action",
	memo_search: "core_action",
	memo_open: "core_action",
	memo_source_open: "core_action",
	memo_restore: "core_action",
	memo_delete_permanently: "core_action",
	summary_fail: "core_action",
	chat_fail: "core_action",
	category_create: "core_action",
	category_update: "core_action",
	category_delete: "core_action",
	feedback_submit: "core_action",
	view_change: "engagement",
	logout: "engagement",
	extension_installed: "engagement",
	extension_uninstall: "engagement",
	login_start: "engagement",
	side_panel_login_click: "engagement",
	header_login_click: "engagement",
	header_memos_click: "engagement",
	sign_up: "core_action",
	memo_status_toggle: "core_action",
	memo_category_change: "core_action",
	memo_plan_change: "core_action",
	memo_undo: "engagement",
	category_suggestion_show: "engagement",
	category_suggestion_apply: "core_action",
	category_suggestion_dismiss: "engagement",
	extension_install_click: "core_action",
	extension_install_dismiss: "engagement",
	open_web_from_extension: "engagement",
	guide_open: "engagement",
	guide_choice: "engagement",
	guide_exit: "engagement",
	install_guide_view: "engagement",
	install_guide_tab_opened: "engagement",
	install_guide_load: "engagement",
	install_guide_login_click: "engagement",
	install_guide_panel_open_click: "engagement",
	install_guide_memos_click: "engagement",
	guide_finish: "engagement",
	extension_setting_change: "engagement",
	guide_step: "engagement",
	memo_first_write: "core_action",
	export_run: "core_action",
	search_no_result: "engagement",
	memo_domain_filter_change: "engagement",
	memo_sort_change: "engagement",
	highlight_create: "core_action",
	highlight_bubble_disable: "engagement",
	highlight_bubble_dismiss: "engagement",
	highlight_delete: "core_action",
	highlight_edit_open: "engagement",
	notice_view: "engagement",
	notice_return: "engagement",
	email_return: "engagement",
	notice_dismiss: "engagement",
	review_prompt_view: "engagement",
	review_prompt_open: "engagement",
	review_prompt_close: "engagement",
	review_prompt_never: "engagement",
	past_memo_show: "engagement",
	past_memo_open: "core_action",
	past_memo_expand: "engagement",
	past_memo_dismiss: "engagement",
	past_memo_view_start: "engagement",
	past_memo_view_result: "engagement",
	past_memo_reuse: "core_action",
	memo_offline_queued: "engagement",
	memo_offline_sync_result: "engagement",
	shortcut_change_click: "engagement",
	blog_subscription_change: "core_action",
	blog_article_open: "core_action",
	blog_article_memo_click: "core_action",
	blog_sync_resume_request: "core_action",
	blog_reading_page_move: "engagement",
	email_unsubscribe: "engagement",
	memo_candidate_select: "core_action",
	plan_past_section_expand: "engagement",
	highlight_bubble_position_change: "engagement",
	blog_reading_sort_change: "engagement",
	blog_source_filter_change: "engagement",
	paywall_shown: "core_action",
	subscribe_cta_clicked: "core_action",
	checkout_started: "core_action",
};
