import { Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { SubmitFeedbackDto } from "./feedback-submit.dto.js";

/** Postgres 문자열 열은 NUL(U+0000)을 담지 못해 저장 전체가 거절된다(22P05). 보이지 않는 문자라 지워도 같은 내용이다 */
const stripNul = (value: string | null | undefined) =>
	value === undefined || value === null ? null : value.replaceAll("\u0000", "");

/** 사용자 피드백 저장 */
@Injectable()
export class FeedbackStore {
	constructor(private readonly prisma: PrismaService) {}

	/**
	 * 피드백을 저장한다(`insertFeedback`). 작성자는 토큰의 사용자이고 익명이면 null이다.
	 * @description 저장하면 DB 트리거(`notify_feedback_to_api`)가 `POST /webhooks/feedback`을 불러 Slack에 알린다 —
	 * 트리거는 SECURITY DEFINER라 이 역할의 권한과 무관하게 돌고, 알림이 실패해도 저장은 되돌리지 않는다.
	 */
	async insert(userId: string | null, feedback: SubmitFeedbackDto) {
		await this.prisma.$executeRaw(Prisma.sql`
			insert into feedback.feedbacks (content, email, source_path, user_id)
			values (
				${stripNul(feedback.content)},
				${stripNul(feedback.email)},
				${stripNul(feedback.source_path)},
				${userId}::uuid
			)`);
	}
}
