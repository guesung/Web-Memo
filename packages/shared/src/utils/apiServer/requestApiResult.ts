import {
	type IFRequestApiOptions,
	requestApi,
	requestApiWithToken,
	type TApiAuthClient,
} from "./requestApi";

/** API 응답을 supabase-js 결과 모양(`{ data, error }`)으로 맞춘 것. 실패는 던지지 않고 `error`에 담는다. */
export type TApiResult<TData> =
	| { data: TData; error: null }
	| { data: null; error: Error };

/**
 * API 서버를 부르고 `{ data }` 응답을 supabase-js 결과 모양으로 돌려준다.
 * @description 세션 없음·2xx 아님·네트워크 실패를 던지지 않고 `error`에 담는다(`ApiRequestError`·`ApiSessionMissingError`는 그대로 담긴다).
 */
export const requestApiResult = async <TData>(
	supabaseClient: TApiAuthClient,
	path: string,
	options?: IFRequestApiOptions,
): Promise<TApiResult<TData>> => {
	try {
		const { data } = await requestApi<{ data: TData }>(
			supabaseClient,
			path,
			options,
		);

		return { data, error: null };
	} catch (error) {
		return {
			data: null,
			error: error instanceof Error ? error : new Error(String(error)),
		};
	}
};

/**
 * 액세스 토큰이 없을 수도 있는 호출(공개 엔드포인트)을 supabase-js 결과 모양으로 돌려준다.
 * @description `accessToken`이 null이면 `Authorization` 헤더를 아예 보내지 않는다. anon key를 Bearer로 보내면 서버가 401로 거절한다.
 * 2xx 아님·네트워크 실패는 던지지 않고 `error`에 담는다.
 */
export const requestApiResultWithToken = async <TData>(
	accessToken: string | null,
	path: string,
	options?: IFRequestApiOptions,
): Promise<TApiResult<TData>> => {
	try {
		const { data } = await requestApiWithToken<{ data: TData }>(
			accessToken,
			path,
			options,
		);

		return { data, error: null };
	} catch (error) {
		return {
			data: null,
			error: error instanceof Error ? error : new Error(String(error)),
		};
	}
};
