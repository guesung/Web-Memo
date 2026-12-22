/** 클라이언트가 Supabase 대신 API 서버로 데이터를 읽고 쓰는 도메인별 전환 스위치. */
interface IFDataApiFlags {
	/** 메모 목록 조회(`MemoService.getMemosPaginated`)를 `GET /memos`로 */
	memoList: boolean;
	/** 메모 목록 조회를 뺀 메모 읽기·쓰기·휴지통(`MemoService`), 과거 메모 후보(`getMemoPage`), 소개 페이지 메모 수를 `/memos`·`/public/memo-count`로 */
	memo: boolean;
	/** 주간 리포트 테스트 발송(`useWeeklyReportTestMutation`)을 `POST /weekly-report/test-send`로 */
	weeklyReportTest: boolean;
	/** 카테고리 조회·저장·수정·삭제(`CategoryService`)를 `/categories`로 */
	category: boolean;
	/** 즐겨찾기 조회·저장·수정·삭제(`FavoriteService`)를 `/favorites`로 */
	favorite: boolean;
	/** 하이라이트(`HighlightService`)와 하이라이트 연결 메모(`HighlightMemoService`)를 `/highlights`·`/highlight-memos`로 */
	highlight: boolean;
}

/**
 * 도메인별 API 전환 플래그. 켜진 도메인만 API 서버를 부르고, 꺼져 있으면 기존 Supabase 경로를 그대로 쓴다.
 * @description 기본은 모두 꺼짐이다. API 서버 배포와 운영 DB 권한 마이그레이션(`api_server` 역할)이 끝난 뒤
 * 도메인별로 `true`로 바꾼다. 이후 도메인(메모 쓰기·카테고리·즐겨찾기·하이라이트·설정 등)은 키를 더한다.
 */
const dataApi: IFDataApiFlags = {
	memoList: false,
	memo: false,
	weeklyReportTest: false,
	category: false,
	favorite: false,
	highlight: false,
};

/**
 * API 서버(apps/api) 주소. Supabase 백엔드를 단계적으로 옮겨 받는 NestJS 서버다(노션 DB-1337).
 * @description Supabase 프로젝트가 하나(운영)라 staging과 운영이 같은 서버를 쓴다. 메일을 보내는 Edge Function의
 * `_shared/apiUrl.ts`와 같은 값이어야 한다.
 */
export const API_SERVER = {
	url: "https://api.webmemo.xyz",
	dataApi,
} as const;
