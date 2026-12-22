import { Injectable, Logger } from "@nestjs/common";
import { ResendService } from "../mail/resend.service.js";
import {
	buildWelcomeEmailHtml,
	buildWelcomeEmailSubject,
	normalizeRecipientName,
} from "./welcome-email-template.js";
import type { WelcomeEmailRecordDto } from "./welcome-email-webhook.dto.js";

const SENDER = "웹 메모 <hello@webmemo.xyz>";
const REPLY_TO = "gueit214@naver.com";

export type WelcomeEmailResult = "sent" | "skipped";

/** 가입 안내 메일 발송. 가입당 한 통이며 트리거가 한 번만 부른다 */
@Injectable()
export class WelcomeEmailService {
	private readonly logger = new Logger(WelcomeEmailService.name);

	constructor(private readonly resend: ResendService) {}

	get isMailConfigured() {
		return this.resend.isConfigured;
	}

	/** 보낼 곳이 없으면(이메일 미동의) 실패가 아니라 건너뜀이다. 발송 실패는 MailDeliveryError로 던진다 */
	async send(
		record: WelcomeEmailRecordDto | undefined,
	): Promise<WelcomeEmailResult> {
		if (!record?.email) {
			this.logger.log(
				`가입 안내 메일 건너뜀 — 이메일 없음, user ${record?.id}`,
			);

			return "skipped";
		}

		const name = normalizeRecipientName(record.name);

		await this.resend.send({
			from: SENDER,
			to: record.email,
			replyTo: REPLY_TO,
			subject: buildWelcomeEmailSubject(name),
			html: buildWelcomeEmailHtml(name),
		});

		return "sent";
	}
}
