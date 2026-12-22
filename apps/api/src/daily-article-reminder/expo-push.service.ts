import { Injectable, Logger } from "@nestjs/common";
import type { PushPayload } from "./blog-digest.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
/** 응답이 없으면 이 시간 뒤 포기한다. 한 명이 멈춰도 나머지 발송이 이어지게 하려는 값이다 */
const EXPO_TIMEOUT_MS = 15_000;

export interface PushResult {
	/** 하나 이상의 토큰으로 발송에 성공했는지 */
	isSent: boolean;
	/** Expo가 더는 유효하지 않다고 알려 준 토큰(DeviceNotRegistered). 호출 쪽이 지운다 */
	deadTokens: string[];
}

interface ExpoTicket {
	status: string;
	details?: { error?: string };
}

/** Expo Push API 호출을 감싼다. 응답 형태가 바뀌면 이 파일만 고친다 */
@Injectable()
export class ExpoPushService {
	private readonly logger = new Logger(ExpoPushService.name);

	/** 보내지 못하면 isSent false로 돌려준다(예외로 던지지 않는다. 실패는 호출 쪽이 센다) */
	async send(
		tokens: { token: string }[],
		payload: PushPayload,
	): Promise<PushResult> {
		const messages = tokens.map(({ token }) => ({
			to: token,
			title: payload.title,
			body: payload.body,
			data: payload.data,
		}));

		let response: Response;

		try {
			response = await fetch(EXPO_PUSH_URL, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(messages),
				signal: AbortSignal.timeout(EXPO_TIMEOUT_MS),
			});
		} catch (error) {
			this.logger.error(
				`Expo Push API 요청 실패: ${error instanceof Error ? error.message : error}`,
			);

			return { isSent: false, deadTokens: [] };
		}

		if (!response.ok) {
			this.logger.error(
				`Expo Push API 오류: status ${response.status}, body ${await response.text()}`,
			);

			return { isSent: false, deadTokens: [] };
		}

		const { data: tickets } = (await response.json()) as {
			data: ExpoTicket[];
		};
		const deadTokens: string[] = [];
		let isSent = false;

		tickets.forEach((ticket, index) => {
			if (ticket.status === "ok") {
				isSent = true;

				return;
			}

			const token = tokens[index]?.token;

			if (ticket.details?.error === "DeviceNotRegistered" && token) {
				deadTokens.push(token);
			}

			this.logger.error(`푸시 티켓 오류: ${JSON.stringify(ticket)}`);
		});

		return { isSent, deadTokens };
	}
}
