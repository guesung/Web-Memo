import type { HighlightRow, MemoRow } from "../../types";
import type { HighlightMemoLink } from "../../types/highlightMemo";
import type { HighlightAnchor } from "../highlight/types";
import type { Category } from "./constant";

export interface PageContentResponse {
	content: string;
	category: Category;
	title: string;
	favicon: string;
}

export interface PageContent {
	content: string;
}

export interface CreateMemoPayload {
	memo: string;
	url: string;
	title: string;
	favIconUrl: string;
	isWish: boolean;
	category_id: number | null;
}

export interface CreateMemoResponse {
	success: boolean;
	error?: string;
}

/** 하이라이트와 실제 메모를 원자적으로 연결하는 전용 요청. */
export interface CreateHighlightMemoPayload {
	highlightId: number;
	memo: string;
}

export type CreateHighlightMemoResponse =
	| {
			success: true;
			memoId: number;
			created: boolean;
			deletedAt: string | null;
	  }
	| {
			success: false;
			reason: "unauthenticated" | "invalid_request" | "save_failed";
	  };

export type GetHighlightMemoLinksResponse =
	| { success: true; links: HighlightMemoLink[] }
	| { success: false; reason: "unauthenticated" | "load_failed" };

export interface YoutubeTranscriptResponse {
	success: boolean;
	transcript: string;
	error?: string;
}

/** content script가 background에 넘기는 조회 대상 URL. 정규화는 background가 한다 */
export interface GetHighlightsByUrlPayload {
	url: string;
}

/** 조회 결과. 실패해도 빈 배열을 돌려준다 — 복원은 조용히 실패해야 한다 */
export interface GetHighlightsByUrlResponse {
	highlights: HighlightRow[];
}

/** 선택 당시의 앵커와 페이지 메타데이터. 사용자 ID는 background가 결정하고 선택 색상은 허용 목록으로 검증한다. */
export interface IFCreateHighlightPayload {
	anchor: HighlightAnchor;
	color: import("../../constants/Highlight").HighlightColor;
	url: string;
	title: string;
	favIconUrl: string;
}

/** 저장 성공 행 또는 사용자에게 안내할 오류 코드. */
export type TCreateHighlightResponse =
	| { success: true; highlight: HighlightRow }
	| {
			success: false;
			error: "unauthenticated" | "invalid_request" | "save_failed";
	  };

/** 현재 페이지에서 실행하는 하이라이트 색상·메모 변경 또는 삭제. */
export interface IFEditHighlightPayload {
	id: number;
	url: string;
	action: "color" | "note" | "delete";
	note?: string;
	color?: import("../../constants/Highlight").HighlightColor;
}

/** 설정이 저장된 계정. 수신자는 자신의 계정과 비교한 뒤 재조회한다. */
export interface IFSettingUpdatedPayload {
	userId: string;
}

/** 웹이 확장에 알리는 로그인 상태. `true`면 웹은 로그인돼 있어 패널도 로그인돼야 한다. */
export interface IFSyncLoginStatusPayload {
	isLoggedIn: boolean;
}

/** 웹 로그아웃 전에 확장이 알려 주는, 계정으로 아직 옮기지 못한 메모 개수. */
export interface IFPendingGuestCountResponse {
	count: number;
}

/** 로그인 전 기기 메모를 조회할 페이지 주소. */
export interface IFGuestPageMemosPayload {
	url: string;
}

/** 설치 가이드가 첫 메모 저장을 판정하는 데 쓰는 기기 메모 필드. */
export type IFGuestPageMemo = Pick<
	MemoRow,
	"id" | "memo" | "created_at" | "updated_at"
>;

/** 이 기기의 비로그인 메모. 알 수 없으면 빈 배열이다. */
export interface IFGuestPageMemosResponse {
	memos: IFGuestPageMemo[];
}

/** 실제 변경된 행 또는 검증·인증·저장 오류. */
export type TEditHighlightResponse = TCreateHighlightResponse;
