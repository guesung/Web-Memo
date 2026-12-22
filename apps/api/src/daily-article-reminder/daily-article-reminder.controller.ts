import {
	ConflictException,
	Controller,
	HttpCode,
	HttpStatus,
	InternalServerErrorException,
	Logger,
	Post,
	UseGuards,
} from "@nestjs/common";
import { ApiWebhookController } from "../openapi/api-docs.js";
import { WebhookSecretGuard } from "../webhook/webhook-secret.guard.js";
import {
	DailyArticleReminderService,
	ReminderBusyError,
} from "./daily-article-reminder.service.js";

/**
 * 일일 아티클 리마인더 푸시 발송. pg_cron(pg_net)이 30분마다 부른다.
 * @description 호출자는 x-webhook-secret 헤더로 확인한다. 본문은 쓰지 않는다(Edge Function 때도 `{}`였다).
 */
@ApiWebhookController("Jobs")
@Controller("jobs/daily-article-reminder")
@UseGuards(WebhookSecretGuard)
export class DailyArticleReminderController {
	private readonly logger = new Logger(DailyArticleReminderController.name);

	constructor(private readonly reminderService: DailyArticleReminderService) {}

	@Post()
	@HttpCode(HttpStatus.OK)
	async run() {
		try {
			return await this.reminderService.run();
		} catch (error) {
			if (error instanceof ReminderBusyError) {
				throw new ConflictException({ error: "job_in_progress" });
			}

			this.logger.error(
				`리마인더 실행 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({
				status: "error",
				message: "internal_error",
			});
		}
	}
}
