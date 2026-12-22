import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation.js";
import {
	type DigestDeps,
	type DigestResult,
	isBlogDigestEnabled,
	runBlogDigest,
} from "./blog-digest.js";
import { DailyArticleReminderStore } from "./daily-article-reminder.store.js";
import { ExpoPushService } from "./expo-push.service.js";
import { getLocalDateString, shouldNotifyNow } from "./time-bucket.js";

const DEFAULT_TIMEZONE = "Asia/Seoul";
/** 오늘 발송 여부를 볼 로그 조회 범위. 어느 타임존이든 "오늘"을 포함하도록 여유를 둔다 */
const RECENT_LOG_HOURS = 48;

export interface ReminderResult {
	status: "success";
	notified: number;
	skipped: number;
	failed: number;
	digest?: DigestResult;
}

/** 이미 같은 작업이 돌고 있다 */
export class ReminderBusyError extends Error {}

/** "08:00:00"과 "08:00"을 같은 값("08:00")으로 맞춘다 */
const toHourMinute = (time: string) => time.slice(0, 5);

const errorMessage = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

/**
 * 일일 아티클 리마인더(위시 글 푸시 + 긱뉴스 묶음 푸시).
 * @description Edge Function daily-article-reminder를 옮겼다. 30분마다 pg_cron이 부르고,
 * 같은 알림 시각·같은 날에 이미 보낸 사용자는 발송 기록으로 건너뛰므로 재시도해도 두 번 보내지 않는다.
 * 한 번에 한 작업만 돈다 — 겹치면 발송 기록이 남기 전에 두 번째 실행이 같은 글을 또 보낼 수 있어서다.
 */
@Injectable()
export class DailyArticleReminderService {
	private readonly logger = new Logger(DailyArticleReminderService.name);
	private isRunning = false;

	constructor(
		private readonly config: ConfigService<Env, true>,
		private readonly store: DailyArticleReminderStore,
		private readonly expoPush: ExpoPushService,
	) {}

	async run(now = new Date()): Promise<ReminderResult> {
		if (this.isRunning) {
			throw new ReminderBusyError("일일 리마인더가 이미 실행 중입니다");
		}

		this.isRunning = true;

		try {
			return await this.sendReminders(now);
		} finally {
			this.isRunning = false;
		}
	}

	private async sendReminders(now: Date): Promise<ReminderResult> {
		let notified = 0;
		let skipped = 0;
		let failed = 0;

		const schedules = await this.store.findEnabledSchedules();
		const userIds = [...new Set(schedules.map((schedule) => schedule.user_id))];
		const timezones = await this.store.findTimezones(userIds);

		const dueSchedules = schedules.filter((schedule) => {
			const timezone = timezones.get(schedule.user_id) ?? DEFAULT_TIMEZONE;

			try {
				return shouldNotifyNow(schedule.notifyTime, timezone, now);
			} catch (error) {
				// 잘못된 timezone 값 하나가 전체 발송을 막지 않게 그 행만 건너뛴다
				this.logger.error(
					`timezone 판정 실패 (user ${schedule.user_id}, ${timezone}): ${errorMessage(error)}`,
				);
				failed++;

				return false;
			}
		});

		const dueUserIds = [
			...new Set(dueSchedules.map((schedule) => schedule.user_id)),
		];
		const recentLogs = await this.store.findRecentLogs(
			dueUserIds,
			new Date(now.getTime() - RECENT_LOG_HOURS * 60 * 60 * 1000),
		);
		const tokensByUser = new Map<string, { token: string }[]>();

		for (const schedule of dueSchedules) {
			try {
				const timezone = timezones.get(schedule.user_id) ?? DEFAULT_TIMEZONE;
				const today = getLocalDateString(now, timezone);
				const notifyTime = toHourMinute(schedule.notifyTime);

				const hasSentToday = (recentLogs.get(schedule.user_id) ?? []).some(
					(log) =>
						log.notifyTime !== null &&
						toHourMinute(log.notifyTime) === notifyTime &&
						getLocalDateString(new Date(log.sent_at), timezone) === today,
				);

				if (hasSentToday) {
					skipped++;
					continue;
				}

				const memo = await this.store.findNextCandidateMemo(schedule.user_id);

				if (!memo) {
					skipped++;
					continue;
				}

				if (!tokensByUser.has(schedule.user_id)) {
					tokensByUser.set(
						schedule.user_id,
						await this.store.findTokens(schedule.user_id),
					);
				}

				const tokens = tokensByUser.get(schedule.user_id) ?? [];

				if (tokens.length === 0) {
					skipped++;
					continue;
				}

				const isSent = await this.push(tokens, {
					title: "오늘 읽을 글",
					body: memo.title,
					data: { url: memo.url, memoId: memo.id },
				});

				if (!isSent) {
					failed++;
					continue;
				}

				// 발송 성공 후에만 기록한다. (user_id, memo_id) 충돌은 이미 발송된 글이라는 뜻이라 무시한다
				try {
					await this.store.insertNotificationLog({
						userId: schedule.user_id,
						memoId: memo.id,
						notifyTime: schedule.notifyTime,
					});
				} catch (error) {
					this.logger.error(
						`발송 로그 기록 실패 (user ${schedule.user_id}): ${errorMessage(error)}`,
					);
					failed++;
				}

				notified++;
			} catch (error) {
				// 한 유저·시각의 실패가 나머지 발송을 막지 않게 한다
				this.logger.error(
					`리마인더 발송 실패 (user ${schedule.user_id}): ${errorMessage(error)}`,
				);
				failed++;
			}
		}

		// 위시 분기와 별개다. 꺼져 있으면(기본) 응답 형태도 그대로다
		const digest = await runBlogDigest(
			{
				enabled: isBlogDigestEnabled(
					this.config.get("BLOG_DIGEST_ENABLED", { infer: true }),
				),
				now,
				schedules,
				timezones,
			},
			this.digestDeps(),
		).catch((error) => {
			this.logger.error(`묶음 알림 실행 실패: ${errorMessage(error)}`);

			return { notified: 0, skipped: 0, failed: 1 };
		});

		return {
			status: "success",
			notified,
			skipped,
			failed,
			...(digest ? { digest } : {}),
		};
	}

	/** 푸시를 보내고 죽은 토큰을 지운다. 하나 이상 성공하면 true */
	private async push(
		tokens: { token: string }[],
		payload: Parameters<ExpoPushService["send"]>[1],
	) {
		const { isSent, deadTokens } = await this.expoPush.send(tokens, payload);

		for (const token of deadTokens) {
			try {
				await this.store.deleteToken(token);
			} catch (error) {
				this.logger.error(`죽은 토큰 삭제 실패: ${errorMessage(error)}`);
			}
		}

		return isSent;
	}

	/** 긱뉴스 묶음 분기가 쓰는 의존성. 판단은 runBlogDigest가 한다 */
	private digestDeps(): DigestDeps {
		return {
			fetchSubscribedUserIds: (userIds) =>
				this.store.findSubscribedUserIds(userIds),
			hasDigestSentOn: (userId, sentOn) =>
				this.store.hasDigestSentOn(userId, sentOn),
			fetchCandidates: (userId) => this.store.findDigestCandidates(userId),
			fetchTokens: (userId) => this.store.findTokens(userId),
			sendPush: (tokens, payload) => this.push(tokens, payload),
			insertLog: (log) => this.store.insertDigestLog(log),
			logError: (message, ...details) =>
				this.logger.error(
					[message, ...details.map((detail) => errorMessage(detail))].join(" "),
				),
		};
	}
}
