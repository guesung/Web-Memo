import {
	BadRequestException,
	Body,
	ConflictException,
	Controller,
	HttpCode,
	HttpStatus,
	InternalServerErrorException,
	Logger,
	NotImplementedException,
	Post,
	ServiceUnavailableException,
	UseGuards,
} from "@nestjs/common";
import { ApiWebhookController } from "../openapi/api-docs.js";
import { WebhookSecretGuard } from "../webhook/webhook-secret.guard.js";
import { parseWeeklyJobBody } from "./parse-job-body.js";
import {
	JobBusyError,
	WeeklyMemoReportService,
} from "./weekly-memo-report.service.js";

/**
 * 주간 리포트·resurface 발송. pg_cron(pg_net)과 운영자의 수동 재발송이 부른다.
 * @description 호출자는 x-webhook-secret 헤더로 확인한다. 본문은 Edge Function weekly-memo-report와 같다:
 * `{}`면 정기 report, `{ kind: "resurface" }`면 resurface, weekStart·userId·resurfaceLimit은 수동 재발송용이다.
 */
@ApiWebhookController("Jobs")
@Controller("jobs/weekly-memo-report")
@UseGuards(WebhookSecretGuard)
export class WeeklyMemoReportController {
	private readonly logger = new Logger(WeeklyMemoReportController.name);

	constructor(
		private readonly weeklyMemoReportService: WeeklyMemoReportService,
	) {}

	@Post()
	@HttpCode(HttpStatus.OK)
	async run(@Body() body: unknown) {
		const parsed = parseWeeklyJobBody(body);

		if (!parsed.ok) {
			if (parsed.error === "test_mode_not_supported") {
				throw new NotImplementedException({ error: parsed.error });
			}

			throw new BadRequestException({ error: parsed.error });
		}

		// 키가 없으면 발송을 시도하지 않는다. 사용자마다 실패 기록만 쌓이는 것을 막는다
		if (!this.weeklyMemoReportService.isMailConfigured) {
			throw new ServiceUnavailableException({
				error: "mail_not_configured",
				message: "RESEND_API_KEY가 설정되지 않아 메일을 보낼 수 없습니다",
			});
		}

		try {
			return parsed.job.kind === "resurface"
				? await this.weeklyMemoReportService.runResurface(parsed.job.options)
				: await this.weeklyMemoReportService.runRegular(parsed.job.options);
		} catch (error) {
			if (error instanceof JobBusyError) {
				throw new ConflictException({ error: "job_in_progress" });
			}

			this.logger.error(
				`주간 리포트 실행 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({
				status: "error",
				message: "internal_error",
			});
		}
	}
}
