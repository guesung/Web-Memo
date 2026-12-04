import { CONFIG } from "@web-memo/env";
import {
	BillingAuthRequiredError,
	getAiLockReason,
	getBillingAuthHeaders,
	type IFBillingErrorBody,
	type TAiLockReason,
} from "@web-memo/shared/hooks/billing";
import type { MemoSupabaseClient } from "@web-memo/shared/types";
import {
	getSupabaseClient,
	SupabaseSessionRequiredError,
} from "@web-memo/shared/utils/extension";

/** AI 라우트가 실패 상태로 응답했다. 상태와 본문으로 잠금 사유를 고른다. */
export class AiRequestError extends Error {
	readonly status: number;
	readonly body: IFBillingErrorBody;
	/** 잠금·로그인·일시 장애 같은 알려진 사유. 알 수 없는 실패면 null */
	readonly reason: TAiLockReason | null;

	constructor(status: number, body: IFBillingErrorBody) {
		super(body.message ?? body.code ?? `AI_${status}`);
		this.name = "AiRequestError";
		this.status = status;
		this.body = body;
		this.reason = getAiLockReason(status, body);
	}
}

/**
 * 로그인 세션의 access token을 Bearer로 붙여 AI 라우트를 부른다.
 * @description 세션이 없으면 요청을 보내지 않고 401과 같은 {@link AiRequestError}를 던진다.
 * 성공 응답은 그대로 돌려주고, 실패 응답은 본문을 읽어 오류로 던진다.
 * @param input.supabaseClient 이미 가진 클라이언트. 없으면 확장 세션 클라이언트를 만든다
 */
export const requestAi = async (input: {
	path: "" | "/chat" | "/category";
	body: unknown;
	signal?: AbortSignal;
	supabaseClient?: MemoSupabaseClient;
}): Promise<Response> => {
	let headers: Headers;
	try {
		const supabaseClient = input.supabaseClient ?? (await getSupabaseClient());
		headers = await getBillingAuthHeaders(supabaseClient, {
			"Content-Type": "application/json",
		});
	} catch (error) {
		if (
			error instanceof BillingAuthRequiredError ||
			error instanceof SupabaseSessionRequiredError
		) {
			throw new AiRequestError(401, { code: "UNAUTHENTICATED" });
		}
		throw error;
	}

	const response = await fetch(`${CONFIG.webUrl}/api/openai${input.path}`, {
		method: "POST",
		headers,
		body: JSON.stringify(input.body),
		signal: input.signal,
	});
	if (!response.ok) {
		const errorBody = (await response
			.json()
			.catch(() => ({}))) as IFBillingErrorBody;
		throw new AiRequestError(response.status, errorBody);
	}

	return response;
};
