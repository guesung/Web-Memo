import {
	Body,
	Controller,
	Logger,
	Post,
	UseFilters,
	UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "../auth/auth-user.js";
import { OptionalUser } from "../auth/current-user.decorator.js";
import { OptionalSupabaseAuthGuard } from "../auth/optional-supabase-auth.guard.js";
import { type DbErrorCodes, runDb } from "../common/db-errors.js";
import { InvalidBodyFilter } from "../memos/invalid-body.filter.js";
import { ApiUserController } from "../openapi/api-docs.js";
import { FeedbackStore } from "./feedback.store.js";
import { FeedbackRateLimitGuard } from "./feedback-rate-limit.guard.js";
import { SubmitFeedbackDto } from "./feedback-submit.dto.js";

const ERROR_CODES: DbErrorCodes = { invalid: "invalid_feedback" };

/**
 * 사용자 피드백 제출. 로그인하지 않아도 보낼 수 있다(원본 RLS가 anon에게도 INSERT를 열어 두었다).
 * @description 토큰(`Authorization: Bearer`)을 보내면 작성자가 그 사용자로 기록되고, 헤더를 빼면 익명이다. 잘못된 토큰은 익명으로 받지 않고 401이다.
 * 클라이언트가 보낸 `user_id`는 무시한다. IP당 분당 5회까지(넘으면 429 `{ error: "rate_limited" }`).
 * 잘못된 본문은 400 `{ error: "invalid_body" | "invalid_feedback", message }`, 그 밖의 실패는 500 `{ error: "internal_error" }`.
 */
@ApiUserController("Feedbacks")
@Controller("feedbacks")
@UseGuards(FeedbackRateLimitGuard, OptionalSupabaseAuthGuard)
@UseFilters(InvalidBodyFilter)
export class FeedbackSubmitController {
	private readonly logger = new Logger(FeedbackSubmitController.name);

	constructor(private readonly feedbackStore: FeedbackStore) {}

	/** `insertFeedback`: 본문 `{ content, email?, source_path? }` → 201 `{ data: null }`(원본도 데이터를 돌려주지 않는다) */
	@Post()
	async submit(
		@OptionalUser() user: AuthUser | null,
		@Body() body: SubmitFeedbackDto,
	) {
		return runDb(this.logger, "피드백 저장", ERROR_CODES, async () => {
			await this.feedbackStore.insert(user?.id ?? null, body);

			return { data: null };
		});
	}
}
