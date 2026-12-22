import {
	Body,
	Controller,
	HttpCode,
	HttpStatus,
	InternalServerErrorException,
	Logger,
	Post,
	ServiceUnavailableException,
	UseGuards,
} from "@nestjs/common";
import { ApiWebhookController } from "../openapi/api-docs.js";
import { WebhookSecretGuard } from "../webhook/webhook-secret.guard.js";
import { WelcomeEmailService } from "./welcome-email.service.js";
import { WelcomeEmailWebhookDto } from "./welcome-email-webhook.dto.js";

/**
 * 가입 안내 메일. auth.users INSERT 트리거가 pg_net으로 부른다.
 * @description 호출자는 x-webhook-secret 헤더로 확인한다. 응답은 Edge Function send-welcome-email과 같다:
 * `{ status: "sent" | "skipped" }`. 트리거는 비동기라 응답을 읽지 않으므로 실패는 로그로 남는다.
 */
@ApiWebhookController("Webhooks")
@Controller("webhooks/welcome-email")
@UseGuards(WebhookSecretGuard)
export class WelcomeEmailController {
	private readonly logger = new Logger(WelcomeEmailController.name);

	constructor(private readonly welcomeEmailService: WelcomeEmailService) {}

	@Post()
	@HttpCode(HttpStatus.OK)
	async receive(@Body() body: WelcomeEmailWebhookDto) {
		// 이메일이 없는 가입은 키가 없어도 건너뜀으로 끝난다(원본과 같은 순서)
		if (body.record?.email && !this.welcomeEmailService.isMailConfigured) {
			throw new ServiceUnavailableException({
				error: "mail_not_configured",
				message: "RESEND_API_KEY가 설정되지 않아 메일을 보낼 수 없습니다",
			});
		}

		try {
			return { status: await this.welcomeEmailService.send(body.record) };
		} catch (error) {
			this.logger.error(
				`가입 안내 메일 발송 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({
				status: "error",
				message: "internal_error",
			});
		}
	}
}
