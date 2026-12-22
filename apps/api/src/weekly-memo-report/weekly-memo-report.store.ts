import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import type { ReportKind } from "../weekly-report/report-token.js";
import type { ResurfaceCandidate } from "./resurface.js";
import type { ReportMemo, ResurfaceMemo } from "./template.js";

export interface ReportSetting {
	userId: string;
	weeklyReportEnabled: boolean;
	weeklyReportEmail: string | null;
}

export interface ReportLogEntry {
	userId: string;
	/** 기간 시작 토요일(KST) YYYY-MM-DD */
	weekStart: string;
	email: string;
	isTest: boolean;
	status: "sent" | "failed" | "holdout";
	kind?: ReportKind;
	variant?: "sent" | "holdout";
	memoIds?: number[];
}

export interface ResurfaceAuthor {
	user_id: string;
	last_memo_at: string | null;
}

interface MemoRow {
	id: bigint;
	user_id: string;
	title: string;
	url: string;
	memo: string;
	created_at: Date | null;
}

const toReportMemo = (row: MemoRow): ResurfaceMemo => ({
	id: Number(row.id),
	title: row.title,
	url: row.url,
	memo: row.memo,
	created_at: row.created_at?.toISOString() ?? null,
});

/**
 * 주간 리포트·resurface가 읽고 쓰는 쿼리를 한곳에 모았다. 도메인 판단은 서비스가 한다.
 * @description 본문 있는 메모(`memo ~ '\S'`)와 위시 아님(`isWish IS NOT TRUE`, NULL 포함)은 Prisma 필터로
 * 쓸 수 없어 raw 쿼리로 읽는다. 조건은 Edge Function 원본(PostgREST 필터)과 같다.
 */
@Injectable()
export class WeeklyMemoReportStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 기간 안에 본문 있는 메모를 쓴 사용자 id */
	async findWeekAuthorIds(rangeStart: Date, rangeEnd: Date) {
		const rows = await this.prisma.$queryRaw<{ user_id: string }[]>`
			select distinct m.user_id
			from memo.memo m
			where m.created_at >= ${rangeStart}::timestamptz
				and m.created_at <= ${rangeEnd}::timestamptz
				and m.deleted_at is null
				and m."isWish" is not true
				and m.user_id is not null
				and m.memo ~ '\\S'`;

		return rows.map((row) => row.user_id);
	}

	/** 사용자들의 기간 안 메모를 최신순으로 한 번에 읽어 사용자별로 묶는다(사용자마다 쿼리하지 않는다) */
	async findWeekMemosByUser(
		userIds: string[],
		rangeStart: Date,
		rangeEnd: Date,
	) {
		const memosByUser = new Map<string, ReportMemo[]>();

		if (userIds.length === 0) {
			return memosByUser;
		}

		const rows = await this.prisma.$queryRaw<MemoRow[]>`
			select m.id, m.user_id, m.title, m.url, m.memo, m.created_at
			from memo.memo m
			where m.user_id = any(${userIds}::uuid[])
				and m.created_at >= ${rangeStart}::timestamptz
				and m.created_at <= ${rangeEnd}::timestamptz
				and m.deleted_at is null
				and m."isWish" is not true
				and m.memo ~ '\\S'
			order by m.created_at desc`;

		for (const row of rows) {
			memosByUser.set(row.user_id, [
				...(memosByUser.get(row.user_id) ?? []),
				toReportMemo(row),
			]);
		}

		return memosByUser;
	}

	/** 사용자별 리포트 설정. 사용자당 행이 둘 이상이면 가장 먼저 만든 행을 쓴다 */
	async findSettings(userIds: string[]) {
		const settings = new Map<string, ReportSetting>();

		if (userIds.length === 0) {
			return settings;
		}

		const rows = await this.prisma.setting.findMany({
			where: { userId: { in: userIds } },
			orderBy: { id: "asc" },
		});

		for (const row of rows) {
			if (row.userId && !settings.has(row.userId)) {
				settings.set(row.userId, {
					userId: row.userId,
					weeklyReportEnabled: row.weeklyReportEnabled,
					weeklyReportEmail: row.weeklyReportEmail,
				});
			}
		}

		return settings;
	}

	/** since 이후 이 사용자의 테스트 발송 기록이 있는지(성공·실패 모두). 테스트 발송의 호출 제한에 쓴다 */
	async hasTestLogSince(userId: string, since: Date) {
		const row = await this.prisma.weeklyReportLog.findFirst({
			where: { userId, isTest: true, createdAt: { gte: since } },
			select: { id: true },
		});

		return row !== null;
	}

	/** 그 주 정기 발송이 이미 성공한 사용자 id */
	async findAlreadySentUserIds(userIds: string[], weekStart: string) {
		if (userIds.length === 0) {
			return new Set<string>();
		}

		const rows = await this.prisma.weeklyReportLog.findMany({
			where: {
				userId: { in: userIds },
				weekStart: toDate(weekStart),
				isTest: false,
				status: "sent",
			},
			select: { userId: true },
		});

		return new Set(rows.map((row) => row.userId));
	}

	/** 로그인 이메일. auth.users를 직접 열지 않고 DB 함수로만 조회한다 */
	async findLoginEmails(userIds: string[]) {
		const emails = new Map<string, string | null>();

		if (userIds.length === 0) {
			return emails;
		}

		const rows = await this.prisma.$queryRaw<
			{ user_id: string; email: string | null }[]
		>`select user_id, email from memo.get_auth_user_emails(${userIds}::uuid[])`;

		for (const row of rows) {
			emails.set(row.user_id, row.email);
		}

		return emails;
	}

	/** 이번 기간 report 대상이 아닌 resurface 후보. DB 함수가 걸러 user_id·마지막 메모 시각만 돌려준다 */
	async findResurfaceCandidates(
		weekStart: string,
		rangeStart: Date,
		rangeEnd: Date,
	): Promise<ResurfaceAuthor[]> {
		const rows = await this.prisma.$queryRaw<
			{ user_id: string; last_memo_at: Date | null }[]
		>`
			select user_id, last_memo_at
			from memo.weekly_resurface_candidates(
				${weekStart}::date, ${rangeStart}::timestamptz, ${rangeEnd}::timestamptz)`;

		return rows.map((row) => ({
			user_id: row.user_id,
			last_memo_at: row.last_memo_at?.toISOString() ?? null,
		}));
	}

	/** since 이후 실제로 보낸 resurface 수(오늘 상한 계산용) */
	countResurfaceSentSince(since: Date) {
		return this.prisma.weeklyReportLog.count({
			where: {
				kind: "resurface",
				status: "sent",
				isTest: false,
				createdAt: { gte: since },
			},
		});
	}

	/** 이 사용자의 "예전 메모" 후보(id·작성일만). 본문은 고른 뒤에 읽어 불필요한 전송을 줄인다 */
	async findResurfaceMemoRefs(
		userId: string,
		cutoff: Date,
	): Promise<ResurfaceCandidate[]> {
		const rows = await this.prisma.$queryRaw<
			{ id: bigint; created_at: Date | null }[]
		>`
			select m.id, m.created_at
			from memo.memo m
			where m.user_id = ${userId}::uuid
				and m.created_at <= ${cutoff}::timestamptz
				and m.deleted_at is null
				and m."isWish" is not true
				and m.memo ~ '\\S'
			order by m.id asc`;

		return rows.flatMap((row) =>
			row.created_at
				? [{ id: Number(row.id), created_at: row.created_at.toISOString() }]
				: [],
		);
	}

	/** 이전에 resurface로 실제 보낸 메모 id. 대조군·실패·테스트 기록은 보낸 게 아니므로 제외한다 */
	async findSentResurfaceMemoIds(userId: string) {
		const rows = await this.prisma.weeklyReportLog.findMany({
			where: {
				userId,
				kind: "resurface",
				variant: "sent",
				isTest: false,
			},
			select: { memoIds: true },
		});

		return new Set(rows.flatMap((row) => (row.memoIds ?? []).map(Number)));
	}

	async findMemosByIds(
		userId: string,
		ids: number[],
	): Promise<ResurfaceMemo[]> {
		const rows = await this.prisma.memo.findMany({
			where: { userId, id: { in: ids.map(BigInt) } },
			orderBy: { createdAt: "asc" },
			// 메일에 쓰는 컬럼만 읽는다. 모델에는 목록용 컬럼이 더 있어, 고르지 않으면 전부 읽어 열 단위 권한에 걸린다
			select: {
				id: true,
				userId: true,
				title: true,
				url: true,
				memo: true,
				createdAt: true,
			},
		});

		return rows.map((row) =>
			toReportMemo({
				id: row.id,
				user_id: row.userId,
				title: row.title,
				url: row.url,
				memo: row.memo,
				created_at: row.createdAt,
			}),
		);
	}

	/**
	 * 발송 결과를 기록한다. 같은 주·같은 사용자의 sent/holdout이 이미 있으면(유니크 인덱스) 쓰지 않고 duplicate를 돌려준다.
	 * @description createMany(skipDuplicates)는 INSERT ... ON CONFLICT DO NOTHING이라 충돌이 예외가 아니라 0건으로 온다.
	 */
	async insertLog(entry: ReportLogEntry): Promise<"inserted" | "duplicate"> {
		const { count } = await this.prisma.weeklyReportLog.createMany({
			data: [
				{
					userId: entry.userId,
					weekStart: toDate(entry.weekStart),
					email: entry.email,
					isTest: entry.isTest,
					status: entry.status,
					kind: entry.kind ?? "report",
					variant: entry.variant,
					memoIds: entry.memoIds?.map(BigInt),
				},
			],
			skipDuplicates: true,
		});

		return count === 0 ? "duplicate" : "inserted";
	}
}

/** date 컬럼이다. 시각 없이 UTC 자정으로 넘겨 날짜가 밀리지 않게 한다 */
const toDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
