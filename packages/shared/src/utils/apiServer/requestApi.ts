import type { SupabaseClient } from "@supabase/supabase-js";
import { API_SERVER } from "../../constants/ApiServer";

type TApiQueryValue = string | number | boolean | null | undefined;

/** `requestApi`가 토큰을 읽는 데만 쓰는 Supabase 클라이언트 모양. 스키마와 무관하다. */
export type TApiAuthClient = Pick<SupabaseClient, "auth">;

export interface IFRequestApiOptions {
	method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
	/** `undefined`·`null` 값은 보내지 않는다. */
	query?: Record<string, TApiQueryValue>;
	body?: unknown;
}

/**
 * 로그인 세션이 없어 API를 부르지 못했다.
 * @description `isLoggedOutError`가 이름으로 로그아웃 상태를 걸러 Sentry에 보고하지 않는다.
 */
export class ApiSessionMissingError extends Error {
	constructor() {
		super("Auth session missing! (API 서버 요청에 쓸 세션이 없습니다)");
		this.name = "AuthSessionMissingError";
	}
}

/** API 서버가 2xx가 아닌 응답을 돌려줬다. 응답 본문의 `{ error, message }`를 담는다. */
export class ApiRequestError extends Error {
	status: number;
	/** 응답 본문의 `error` 코드. 예: `rate_limited`, `invalid_query` */
	code: string | null;

	constructor({
		status,
		code,
		message,
	}: {
		status: number;
		code: string | null;
		message?: string | null;
	}) {
		super(message || code || `API request failed with status ${status}`);
		this.name = "ApiRequestError";
		this.status = status;
		this.code = code;
	}
}

const toSearchParams = (query: IFRequestApiOptions["query"]) => {
	const searchParams = new URLSearchParams();

	for (const [key, value] of Object.entries(query ?? {})) {
		if (value !== undefined && value !== null) {
			searchParams.append(key, String(value));
		}
	}

	return searchParams.toString();
};

const readJson = async (response: Response): Promise<unknown> => {
	try {
		return await response.json();
	} catch {
		return null;
	}
};

const readString = (body: unknown, key: "error" | "message") => {
	if (typeof body !== "object" || body === null) {
		return null;
	}
	const value = (body as Record<string, unknown>)[key];

	return typeof value === "string" ? value : null;
};

/**
 * 이미 가진 액세스 토큰으로 API 서버를 호출하고 JSON 응답을 돌려준다.
 * @description Supabase 클라이언트가 없는 서버 코드(Next 서버 등)가 쓴다. 2xx가 아니면 `ApiRequestError`를 던진다.
 * 네트워크 실패는 `fetch`의 `TypeError`가 그대로 올라간다. `init`은 `fetch`에 그대로 얹는다(예: Next의 `next.revalidate`).
 */
export const requestApiWithToken = async <TResponse>(
	accessToken: string | null,
	path: string,
	{ method = "GET", query, body }: IFRequestApiOptions = {},
	init: RequestInit = {},
): Promise<TResponse> => {
	const queryString = toSearchParams(query);
	const url = `${API_SERVER.url}${path}${queryString ? `?${queryString}` : ""}`;

	const response = await fetch(url, {
		...init,
		method,
		headers: {
			...(accessToken && { Authorization: `Bearer ${accessToken}` }),
			...(body !== undefined && { "Content-Type": "application/json" }),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const json = await readJson(response);

	if (!response.ok) {
		throw new ApiRequestError({
			status: response.status,
			code: readString(json, "error"),
			message: readString(json, "message"),
		});
	}

	return json as TResponse;
};

/**
 * 로그인 사용자의 Supabase 액세스 토큰으로 API 서버를 호출하고 JSON 응답을 돌려준다.
 * @description 세션이 없으면 `ApiSessionMissingError`, 2xx가 아니면 `ApiRequestError`를 던진다.
 * 네트워크 실패는 `fetch`의 `TypeError`가 그대로 올라간다.
 */
export const requestApi = async <TResponse>(
	supabaseClient: TApiAuthClient,
	path: string,
	options: IFRequestApiOptions = {},
): Promise<TResponse> => {
	const { data } = await supabaseClient.auth.getSession();
	const accessToken = data.session?.access_token;

	if (!accessToken) {
		throw new ApiSessionMissingError();
	}

	return requestApiWithToken<TResponse>(accessToken, path, options);
};
