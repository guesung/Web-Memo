import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { DIGEST_BLOG_ID, type DigestCandidates } from "./blog-digest.js";

export interface ScheduleRow {
	user_id: string;
	/** "HH:MM:SS" */
	notifyTime: string;
}

export interface RecentLog {
	user_id: string;
	/** "HH:MM:SS" */
	notifyTime: string | null;
	sent_at: string;
}

export interface CandidateMemo {
	id: number;
	title: string;
	url: string;
}

/** time 컬럼은 Prisma가 1970-01-01의 Date로 주므로 "HH:MM:SS"로 되돌린다 */
const toTimeString = (value: Date) => value.toISOString().slice(11, 19);

const toTimeDate = (value: string) => new Date(`1970-01-01T${value}Z`);

/**
 * 일일 리마인더가 읽고 쓰는 쿼리를 한곳에 모았다. 발송 판단은 서비스가 한다.
 */
@Injectable()
export class DailyArticleReminderStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 켜져 있는 알림 시각 전부 */
	async findEnabledSchedules(): Promise<ScheduleRow[]> {
		const rows = await this.prisma.notificationSchedule.findMany({
			where: { isEnabled: true },
			select: { userId: true, notifyTime: true },
		});

		return rows.map((row) => ({
			user_id: row.userId,
			notifyTime: toTimeString(row.notifyTime),
		}));
	}

	/** 사용자별 시간대. 설정 행이 없으면 호출 쪽이 기본값을 쓴다 */
	async findTimezones(userIds: string[]) {
		const timezones = new Map<string, string>();

		if (userIds.length === 0) {
			return timezones;
		}

		const rows = await this.prisma.notificationSetting.findMany({
			where: { userId: { in: userIds } },
			select: { userId: true, timezone: true },
		});

		for (const row of rows) {
			timezones.set(row.userId, row.timezone);
		}

		return timezones;
	}

	/** since 이후 발송 이력(알림 시각이 기록된 것만)을 사용자별로 모은다 */
	async findRecentLogs(userIds: string[], since: Date) {
		const logsByUser = new Map<string, RecentLog[]>();

		if (userIds.length === 0) {
			return logsByUser;
		}

		const rows = await this.prisma.notificationLog.findMany({
			where: {
				userId: { in: userIds },
				notifyTime: { not: null },
				sentAt: { gte: since },
			},
			select: { userId: true, notifyTime: true, sentAt: true },
		});

		for (const row of rows) {
			logsByUser.set(row.userId, [
				...(logsByUser.get(row.userId) ?? []),
				{
					user_id: row.userId,
					notifyTime: row.notifyTime ? toTimeString(row.notifyTime) : null,
					sent_at: row.sentAt.toISOString(),
				},
			]);
		}

		return logsByUser;
	}

	/**
	 * 위시리스트(삭제되지 않은 것) 중 발송 이력이 없는 가장 오래된 메모 1건.
	 * @description 발송된 id를 읽어 와 거르지 않고 NOT EXISTS로 DB가 거른 채 한 건만 읽는다.
	 */
	async findNextCandidateMemo(userId: string): Promise<CandidateMemo | null> {
		const [row] = await this.prisma.$queryRaw<
			{ id: bigint; title: string; url: string }[]
		>`
			select m.id, m.title, m.url
			from memo.memo m
			where m.user_id = ${userId}::uuid
				and m."isWish" = true
				and m.deleted_at is null
				and not exists (
					select 1 from memo.notification_log l
					where l.user_id = m.user_id and l.memo_id = m.id
				)
			order by m.created_at asc, m.id asc
			limit 1`;

		return row ? { id: Number(row.id), title: row.title, url: row.url } : null;
	}

	async findTokens(userId: string) {
		return this.prisma.pushToken.findMany({
			where: { userId },
			select: { token: true },
		});
	}

	/** 죽은 토큰(DeviceNotRegistered)을 지운다 */
	async deleteToken(token: string) {
		await this.prisma.pushToken.deleteMany({ where: { token } });
	}

	/**
	 * 위시 리마인더 발송 기록. (user_id, memo_id)가 이미 있으면 쓰지 않고 duplicate를 돌려준다.
	 * @description createMany(skipDuplicates)는 ON CONFLICT DO NOTHING이라 충돌이 예외가 아니라 0건으로 온다.
	 */
	async insertNotificationLog(log: {
		userId: string;
		memoId: number;
		notifyTime: string;
	}): Promise<"inserted" | "duplicate"> {
		const { count } = await this.prisma.notificationLog.createMany({
			data: [
				{
					userId: log.userId,
					memoId: BigInt(log.memoId),
					notifyTime: toTimeDate(log.notifyTime),
				},
			],
			skipDuplicates: true,
		});

		return count === 0 ? "duplicate" : "inserted";
	}

	/** 블로그를 구독 중인 사용자만 */
	async findSubscribedUserIds(userIds: string[]) {
		if (userIds.length === 0) {
			return new Set<string>();
		}

		const rows = await this.prisma.blogSubscription.findMany({
			where: {
				blogId: DIGEST_BLOG_ID,
				active: true,
				unsubscribedAt: null,
				userId: { in: userIds },
			},
			select: { userId: true },
		});

		return new Set(rows.map((row) => row.userId));
	}

	async hasDigestSentOn(userId: string, sentOn: string) {
		const count = await this.prisma.blogDigestLog.count({
			where: {
				userId,
				blogId: DIGEST_BLOG_ID,
				sentOn: new Date(`${sentOn}T00:00:00.000Z`),
			},
		});

		return count > 0;
	}

	/** 마지막 묶음 이후 새로 들어온, 아직 메모하지 않은 글의 개수·최신 제목(DB 함수가 집계한다) */
	async findDigestCandidates(userId: string): Promise<DigestCandidates> {
		const [row] = await this.prisma.$queryRaw<{ result: DigestCandidates }[]>`
			select memo.get_blog_digest_candidates(${userId}::uuid, ${DIGEST_BLOG_ID}) as result`;

		if (!row) {
			throw new Error("묶음 후보 조회 결과가 없습니다");
		}

		return row.result;
	}

	/** 같은 날 기록이 이미 있으면(유니크) 조용히 끝난다. 그 외 실패는 던진다 */
	async insertDigestLog(log: {
		userId: string;
		sentOn: string;
		articleCount: number;
	}) {
		await this.prisma.blogDigestLog.createMany({
			data: [
				{
					userId: log.userId,
					blogId: DIGEST_BLOG_ID,
					sentOn: new Date(`${log.sentOn}T00:00:00.000Z`),
					articleCount: log.articleCount,
				},
			],
			skipDuplicates: true,
		});
	}
}
