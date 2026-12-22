/** 카카오 로그인 실패. 상태 코드와 응답의 error 문구를 Edge Function kakao-auth와 같게 유지하려고 함께 담는다 */
export class KakaoAuthError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
	}
}
