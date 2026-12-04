/**
 * API 서버(apps/api) 주소. Supabase 백엔드를 단계적으로 옮겨 받는 NestJS 서버다(노션 DB-1337).
 * @description Supabase 프로젝트가 하나(운영)라 staging과 운영이 같은 서버를 쓴다. 메일을 보내는 Edge Function의
 * `_shared/apiUrl.ts`와 같은 값이어야 한다.
 */
export const API_SERVER = {
	url: "https://api.webmemo.xyz",
} as const;
