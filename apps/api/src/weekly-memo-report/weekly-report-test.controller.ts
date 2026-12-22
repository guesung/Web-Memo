import {
	BadRequestException,
	Body,
	Controller,
	HttpCode,
	HttpException,
	HttpStatus,
	InternalServerErrorException,
	Logger,
	Post,
	ServiceUnavailableException,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import { ApiUserController } from "../openapi/api-docs.js";
import {
	type TestReportKind,
	TestSendError,
	type TestSendErrorCode,
	WeeklyMemoReportService,
} from "./weekly-memo-report.service.js";

/** 실패 코드 → 상태 코드. Edge Function weekly-memo-report의 mode:"test" 응답과 같다 */
const TEST_SEND_STATUS: Record<TestSendErrorCode, HttpStatus> = {
	rate_limited: HttpStatus.TOO_MANY_REQUESTS,
	invalid_email: HttpStatus.BAD_REQUEST,
	no_resurface_memos: HttpStatus.NOT_FOUND,
	send_failed: HttpStatus.BAD_GATEWAY,
};

/**
 * 설정 화면의 주간 리포트 "테스트 발송". 로그인한 사용자 본인에게만 보낸다.
 * @description 본문 `{ kind?: "report" | "resurface" }`(기본 report). 성공 `{ status: "ok", email }`,
 * 실패 `{ error }` — 401 unauthorized · 400 invalid_kind/invalid_email · 404 no_resurface_memos ·
 * 429 rate_limited(60초에 한 번) · 502 send_failed · 503 mail_not_configured.
 */
@ApiUserController("WeeklyReport")
@Controller("weekly-report")
@UseGuards(SupabaseAuthGuard)
export class WeeklyReportTestController {
	private readonly logger = new Logger(WeeklyReportTestController.name);

	constructor(
		private readonly weeklyMemoReportService: WeeklyMemoReportService,
	) {}

	@Post("test-send")
	@HttpCode(HttpStatus.OK)
	async testSend(@CurrentUser() user: AuthUser, @Body() body: unknown) {
		const kind = readKind(body);

		if (!kind) {
			throw new BadRequestException({ error: "invalid_kind" });
		}

		if (!this.weeklyMemoReportService.isMailConfigured) {
			throw new ServiceUnavailableException({
				error: "mail_not_configured",
				message: "RESEND_API_KEY가 설정되지 않아 메일을 보낼 수 없습니다",
			});
		}

		try {
			return await this.weeklyMemoReportService.sendTest(user, kind);
		} catch (error) {
			if (error instanceof TestSendError) {
				throw new HttpException(
					{ error: error.code },
					TEST_SEND_STATUS[error.code],
				);
			}

			this.logger.error(
				`테스트 발송 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({
				status: "error",
				message: "internal_error",
			});
		}
	}
}

/** 본문이 없거나 kind가 없으면 report. 알 수 없는 값이면 null */
const readKind = (body: unknown): TestReportKind | null => {
	const kind =
		typeof body === "object" && body !== null && !Array.isArray(body)
			? (body as { kind?: unknown }).kind
			: undefined;

	if (kind === undefined || kind === "report") {
		return "report";
	}

	return kind === "resurface" ? "resurface" : null;
};
