import type { MemoSupabaseClient } from "../../types";
import type { IFBillingErrorBody, TAiLockReason } from "./types";

/** 로그인 세션 없이 청구 API를 부르려 할 때 던진다. 요청은 보내지 않는다. */
export class BillingAuthRequiredError extends Error {
	constructor() {
		super("BILLING_AUTH_REQUIRED");
		this.name = "BillingAuthRequiredError";
	}
}

/** 청구 API가 실패 상태 코드로 응답했을 때 던진다. */
export class BillingRequestError extends Error {
	readonly status: number;
	readonly body: IFBillingErrorBody;

	constructor(status: number, body: IFBillingErrorBody) {
		super(body.message ?? body.code ?? `BILLING_${status}`);
		this.name = "BillingRequestError";
		this.status = status;
		this.body = body;
	}
}

/** 현재 세션의 access token을 Authorization 헤더로 붙인다. 세션이 없으면 던진다. */
export const getBillingAuthHeaders = async (
	supabaseClient: MemoSupabaseClient,
	init?: HeadersInit,
) => {
	const { data, error } = await supabaseClient.auth.getSession();
	if (error || !data.session) throw new BillingAuthRequiredError();
	const headers = new Headers(init);
	headers.set("Authorization", `Bearer ${data.session.access_token}`);
	return headers;
};

/**
 * 인증된 청구 API 요청. 비밀 키는 클라이언트에서 다루지 않는다.
 * @param input.baseUrl 확장처럼 다른 origin에서 부를 때 웹 주소. 웹에서는 비운다.
 * @returns 응답 본문. 2xx가 아니면 {@link BillingRequestError}를 던진다(202는 2xx다).
 */
export const requestBilling = async <T>(input: {
	supabaseClient: MemoSupabaseClient;
	path: string;
	baseUrl?: string;
	init?: RequestInit;
}): Promise<{ status: number; body: T }> => {
	const headers = await getBillingAuthHeaders(
		input.supabaseClient,
		input.init?.headers,
	);
	headers.set("Content-Type", "application/json");
	const response = await fetch(
		`${input.baseUrl ?? ""}/api/billing/${input.path}`,
		{ ...input.init, headers, cache: "no-store" },
	);
	const body = (await response.json().catch(() => ({}))) as T &
		IFBillingErrorBody;
	if (!response.ok) throw new BillingRequestError(response.status, body);
	return { status: response.status, body };
};

/** AI 라우트의 실패 응답을 잠금 사유로 바꾼다. 잠금이 아닌 실패면 null. */
export const getAiLockReason = (
	status: number,
	body: IFBillingErrorBody,
): TAiLockReason | null => {
	if (status === 401) return "unauthenticated";
	if (status === 403 && body.code === "PAYMENT_REQUIRED") {
		return body.reason === "trial_exhausted"
			? "trialExhausted"
			: "paymentRequired";
	}
	if (status === 429 && body.code === "AI_QUOTA") return "exhausted";
	if (status === 429 && body.code === "AI_BUSY") return "busy";
	if (status === 503 && body.code === "AI_UNAVAILABLE") return "unavailable";
	return null;
};
