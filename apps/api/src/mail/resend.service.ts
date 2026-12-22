import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation.js";

const RESEND_URL = "https://api.resend.com/emails";
/** 응답이 없으면 이 시간 뒤 포기한다. 한 통이 멈춰도 나머지 발송이 이어지게 하려는 값이다 */
const RESEND_TIMEOUT_MS = 15_000;

export interface OutgoingEmail {
	from: string;
	to: string;
	replyTo: string;
	subject: string;
	html: string;
	headers?: Record<string, string>;
}

export class MailDeliveryError extends Error {}

/**
 * Resend HTTP API로 메일을 보낸다. 외부 API 호출은 여기 한 곳이다.
 * @description 키가 없으면 isConfigured가 false라 호출 쪽이 발송 시도 전에 멈출 수 있다.
 */
@Injectable()
export class ResendService {
	constructor(private readonly config: ConfigService<Env, true>) {}

	/** 빈 문자열도 "없음"으로 본다(GitHub Secret이 비어 env 파일에 `RESEND_API_KEY=`로 적히는 경우) */
	get isConfigured() {
		return Boolean(this.config.get("RESEND_API_KEY", { infer: true }));
	}

	/** 보내지 못하면 MailDeliveryError. 응답 본문은 메시지에만 담고 로그로만 쓴다 */
	async send(email: OutgoingEmail) {
		const apiKey = this.config.get("RESEND_API_KEY", { infer: true });

		if (!apiKey) {
			throw new MailDeliveryError("RESEND_API_KEY가 설정되지 않았습니다");
		}

		let response: Response;

		try {
			response = await fetch(RESEND_URL, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${apiKey}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					from: email.from,
					to: [email.to],
					reply_to: email.replyTo,
					subject: email.subject,
					html: email.html,
					headers: email.headers,
				}),
				signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
			});
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);

			throw new MailDeliveryError(`Resend 요청 실패 — ${reason}`);
		}

		if (!response.ok) {
			throw new MailDeliveryError(
				`Resend 전송 실패 — status ${response.status}, body ${await response.text()}`,
			);
		}
	}
}
