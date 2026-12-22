import {
	type IFRequestApiOptions,
	requestApi,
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
