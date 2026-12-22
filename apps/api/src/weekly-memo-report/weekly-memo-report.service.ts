import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.validation.js";
import { ResendService } from "../mail/resend.service.js";
import {
	type ReportKind,
	signClickToken,
	signUnsubscribeToken,
} from "../weekly-report/report-token.js";
import { readWebUrl } from "../weekly-report/web-url.js";
import {
	getKstDayStart,
	isHoldoutUser,
	orderByWeekSeed,
	pickResurfaceMemos,
	RESURFACE_DAILY_CAP,
	RESURFACE_MIN_AGE_DAYS,
	takeMostRecentAuthors,
} from "./resurface.js";
import {
	buildResurfaceHtml,
	buildResurfaceSubject,
	buildWeeklyReportHtml,
	buildWeeklyReportSubject,
	type TrackLink,
} from "./template.js";
import {
	getCompletedWeekRange,
	getCurrentWeekRange,
	getWeekRangeFromStartDate,
} from "./week-range.js";
import {
	type ReportLogEntry,
	WeeklyMemoReportStore,
} from "./weekly-memo-report.store.js";

const SENDER = "웹 메모 <hello@webmemo.xyz>";
const REPLY_TO = "gueit214@naver.com";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** 메일 링크(클릭 기록·수신 거부)가 가리키는 API 서버의 공개 주소. Edge Function 원본의 API_URL과 같다 */
const API_URL = "https://api.webmemo.xyz";
/** 연속 발송 실패가 이만큼 쌓이면 그날 실행을 멈춘다 (Resend 일일 한도 등 전면 실패에 계속 두드리지 않는다) */
const MAX_CONSECUTIVE_FAILURES = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface RegularOptions {
	/** 지난 기간을 다시 보낼 때 그 기간 시작 토요일의 KST 날짜(YYYY-MM-DD). 없으면 가장 최근에 끝난 기간 */
	weekStart?: string;
	/** 한 사용자에게만 보낼 때의 user_id. 없으면 대상 전원 */
	userId?: string;
}

export interface ResurfaceOptions {
	/** 주어지면 대상을 마지막 본문 메모 작성일 내림차순 상위 N명으로 자르고, RESURFACE_ENABLED와 무관하게 실행한다 */
	resurfaceLimit?: number;
	/** 한 사용자에게만 보낼 때의 user_id */
	userId?: string;
}

export interface RegularResult {
	status: "ok";
	sent: number;
	skipped: number;
	failed: number;
}

export interface ResurfaceResult {
	status: "ok";
	sent: number;
	holdout: number;
	skipped: number;
	failed: number;
	disabled?: true;
	capped?: boolean;
}

/** 이미 같은 종류의 작업이 돌고 있다 */
export class JobBusyError extends Error {}

/** 테스트 발송을 못 한 이유. 값이 응답의 `{ error }` 코드다(Edge Function 원본과 같다) */
export type TestSendErrorCode =
	| "rate_limited"
	| "invalid_email"
	| "no_resurface_memos"
	| "send_failed";

export class TestSendError extends Error {
	constructor(readonly code: TestSendErrorCode) {
		super(code);
	}
}

export type TestReportKind = "report" | "resurface";

/** 같은 사용자의 테스트 발송 간격. 이보다 짧으면 rate_limited */
const TEST_RATE_LIMIT_SECONDS = 60;

const isValidEmail = (email: string | null | undefined): email is string =>
	Boolean(email) && EMAIL_PATTERN.test(email as string);

const errorMessage = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

/**
 * 주간 리포트(report)와 다시 꺼내기(resurface) 메일 발송.
 * @description Edge Function weekly-memo-report의 정기 모드를 옮겼다. 한 번에 한 작업만 돈다 —
 * 크론과 수동 호출이 겹치면 같은 사용자에게 두 통이 나갈 수 있어서다(발송 기록은 메일을 보낸 뒤에 남긴다).
 * 컨테이너가 중간에 교체돼 끊겨도 같은 호출을 다시 하면 그 주 sent/holdout 기록이 있는 사용자는 건너뛴다.
 */
@Injectable()
export class WeeklyMemoReportService {
	private readonly logger = new Logger(WeeklyMemoReportService.name);
	private isRunning = false;
	/** 테스트 발송이 진행 중인 사용자. 더블 클릭 두 요청이 발송 기록이 남기 전에 둘 다 통과하는 것을 막는다 */
	private readonly testSendingUserIds = new Set<string>();

	constructor(
		private readonly config: ConfigService<Env, true>,
		private readonly store: WeeklyMemoReportStore,
		private readonly resend: ResendService,
	) {}

	/** Resend 키가 있어 메일을 보낼 수 있는지 */
	get isMailConfigured() {
		return this.resend.isConfigured;
	}

	/**
	 * 정기 모드: 가장 최근에 끝난 기간(토 10:00 KST ~ 다음 토 10:00 KST)에 메모를 쓴 사용자 중
	 * 리포트를 끄지 않은 사람에게 보낸다. weekStart·userId를 주면 그 기간·그 사용자만(수동 재발송).
	 */
	runRegular(options: RegularOptions = {}, now = new Date()) {
		return this.exclusive(() => this.sendRegular(options, now));
	}

	/**
	 * resurface 모드: 이번 기간에 본문 메모를 안 쓴 사람에게 예전 메모를 보낸다. 대조군 절반은 기록만 남긴다.
	 * @description 한 사람은 한 주에 한 통이다(report 대상이 아니고, 그 주 sent/holdout 기록이 없어야 한다).
	 * 하루 상한은 발송군에만 센다. 상한에 닿으면 멈추고, 남은 사람은 다음 날 같은 순서로 이어진다.
	 */
	runResurface(options: ResurfaceOptions = {}, now = new Date()) {
		return this.exclusive(() => this.sendResurface(options, now));
	}

	/**
	 * 테스트 발송: 로그인한 사용자 본인에게 `[테스트]` 메일을 한 통 보낸다. Edge Function 원본의 mode:"test"와 같다.
	 * @description 받는 주소는 설정에 넣은 주소가 우선이고 없으면 로그인 이메일이다. 이번 진행 중인 기간의 메모(report)나
	 * 예전 메모(resurface)로 만들고, 클릭은 기록하지 않으며 이전 발송 기록으로 제외하지 않는다.
	 * 호출 제한은 60초에 한 번이다 — 기준은 DB의 테스트 발송 기록이라 서버를 다시 띄워도 이어진다.
	 */
	async sendTest(
		user: { id: string; email: string | null },
		kind: TestReportKind,
		now = new Date(),
	): Promise<{ status: "ok"; email: string }> {
		if (this.testSendingUserIds.has(user.id)) {
			throw new TestSendError("rate_limited");
		}

		this.testSendingUserIds.add(user.id);

		try {
			return await this.deliverTest(user, kind, now);
		} finally {
			this.testSendingUserIds.delete(user.id);
		}
	}

	private async deliverTest(
		user: { id: string; email: string | null },
		kind: TestReportKind,
		now: Date,
	) {
		const userId = user.id;
		const { startUtc, weekStart, rangeLabel } = getCurrentWeekRange(now);
		const since = new Date(now.getTime() - TEST_RATE_LIMIT_SECONDS * 1000);

		if (await this.store.hasTestLogSince(userId, since)) {
			throw new TestSendError("rate_limited");
		}

		const settings = await this.store.findSettings([userId]);
		const email = this.pickEmail(
			settings.get(userId)?.weeklyReportEmail,
			user.email,
		);

		if (!email) {
			throw new TestSendError("invalid_email");
		}

		const unsubscribe = this.buildUnsubscribeLinks(userId);
		let message: { subject: string; html: string };
		let logExtra: Pick<ReportLogEntry, "kind" | "variant" | "memoIds"> = {};

		if (kind === "resurface") {
			const cutoff = new Date(now.getTime() - RESURFACE_MIN_AGE_DAYS * DAY_MS);
			const picked = pickResurfaceMemos({
				candidates: await this.store.findResurfaceMemoRefs(userId, cutoff),
				excludeIds: new Set(),
				now,
				seed: `${userId}:${weekStart}`,
			});

			if (picked.length === 0) {
				throw new TestSendError("no_resurface_memos");
			}

			const memos = await this.store.findMemosByIds(
				userId,
				picked.map((memo) => memo.id),
			);

			message = {
				subject: buildResurfaceSubject({ memos, now, isTest: true }),
				html: buildResurfaceHtml({
					memos,
					isTest: true,
					unsubscribeUrl: unsubscribe.pageUrl,
				}),
			};
			logExtra = {
				kind: "resurface",
				variant: "sent",
				memoIds: memos.map((memo) => memo.id),
			};
		} else {
			const memos =
				(await this.store.findWeekMemosByUser([userId], startUtc, now)).get(
					userId,
				) ?? [];

			message = {
				subject: buildWeeklyReportSubject({
					count: memos.length,
					isTest: true,
				}),
				html: buildWeeklyReportHtml({
					memos,
					total: memos.length,
					rangeLabel,
					isTest: true,
					unsubscribeUrl: unsubscribe.pageUrl,
				}),
			};
		}

		try {
			await this.resend.send({
				from: SENDER,
				to: email,
				replyTo: REPLY_TO,
				...message,
				headers: this.unsubscribeHeaders(unsubscribe),
			});
		} catch (error) {
			this.logger.error(
				`테스트 ${kind} 발송 실패 (user ${userId}): ${errorMessage(error)}`,
			);
			await this.recordFailure({
				userId,
				weekStart,
				email,
				isTest: true,
				status: "failed",
				kind: kind === "resurface" ? "resurface" : undefined,
			});

			throw new TestSendError("send_failed");
		}

		// 기록 실패는 이미 나간 메일을 되돌리지 않는다. record가 에러 로그를 남긴다
		await this.record({
			userId,
			weekStart,
			email,
			isTest: true,
			status: "sent",
			...logExtra,
		});

		return { status: "ok" as const, email };
	}

	private async exclusive<T>(job: () => Promise<T>) {
		if (this.isRunning) {
			throw new JobBusyError("주간 리포트 발송이 이미 실행 중입니다");
		}

		this.isRunning = true;

		try {
			return await job();
		} finally {
			this.isRunning = false;
		}
	}

	private async sendRegular(
		options: RegularOptions,
		now: Date,
	): Promise<RegularResult> {
		const { startUtc, endUtc, weekStart, rangeLabel } = options.weekStart
			? getWeekRangeFromStartDate(options.weekStart)
			: getCompletedWeekRange(now);
		// 끝난 기간은 now로 자르지 않는다. 쿼리가 lte라 미포함 끝(endUtc)보다 1ms 앞에서 닫는다
		const rangeEnd = new Date(endUtc.getTime() - 1);
		let sent = 0;
		let skipped = 0;
		let failed = 0;

		const authorIds = (
			await this.store.findWeekAuthorIds(startUtc, rangeEnd)
		).filter((userId) => !options.userId || userId === options.userId);
		const [settings, alreadySentUserIds] = await Promise.all([
			this.store.findSettings(authorIds),
			this.store.findAlreadySentUserIds(authorIds, weekStart),
		]);

		// 설정 행이 없으면 기본값(켜짐)으로 본다. 직접 끈 사람과 이미 보낸 사람만 뺀다
		const targetIds = authorIds.filter(
			(userId) =>
				settings.get(userId)?.weeklyReportEnabled !== false &&
				!alreadySentUserIds.has(userId),
		);

		skipped += authorIds.length - targetIds.length;

		// 사용자마다 쿼리하지 않도록 메모와 로그인 이메일을 한 번에 읽는다
		const [memosByUser, loginEmails] = await Promise.all([
			this.store.findWeekMemosByUser(targetIds, startUtc, rangeEnd),
			this.store.findLoginEmails(
				targetIds.filter(
					(userId) =>
						!isValidEmail(settings.get(userId)?.weeklyReportEmail?.trim()),
				),
			),
		]);

		for (const userId of targetIds) {
			try {
				const email = this.pickEmail(
					settings.get(userId)?.weeklyReportEmail,
					loginEmails.get(userId),
				);
				const memos = memosByUser.get(userId) ?? [];

				if (!email || memos.length === 0) {
					skipped++;
					continue;
				}

				try {
					const unsubscribe = this.buildUnsubscribeLinks(userId);

					await this.resend.send({
						from: SENDER,
						to: email,
						replyTo: REPLY_TO,
						subject: buildWeeklyReportSubject({
							count: memos.length,
							isTest: false,
						}),
						html: buildWeeklyReportHtml({
							memos,
							total: memos.length,
							rangeLabel,
							isTest: false,
							unsubscribeUrl: unsubscribe.pageUrl,
							trackLink: this.createTrackLink({
								userId,
								weekStart,
								kind: "report",
							}),
						}),
						headers: this.unsubscribeHeaders(unsubscribe),
					});
				} catch (error) {
					this.logger.error(
						`주간 리포트 발송 실패 (user ${userId}): ${errorMessage(error)}`,
					);
					failed++;
					await this.recordFailure({
						userId,
						weekStart,
						email,
						isTest: false,
						status: "failed",
					});
					continue;
				}

				const outcome = await this.record({
					userId,
					weekStart,
					email,
					isTest: false,
					status: "sent",
				});

				// 같은 주 발송이 동시에 끝났다는 뜻이다. 중복 집계하지 않는다
				if (outcome === "duplicate") {
					skipped++;
					continue;
				}

				sent++;
			} catch (error) {
				// 한 사용자의 실패가 나머지 발송을 막지 않게 한다
				this.logger.error(
					`주간 리포트 처리 실패 (user ${userId}): ${errorMessage(error)}`,
				);
				failed++;
			}
		}

		return { status: "ok", sent, skipped, failed };
	}

	private async sendResurface(
		options: ResurfaceOptions,
		now: Date,
	): Promise<ResurfaceResult> {
		const isManual = options.resurfaceLimit !== undefined;

		// 크론 실행은 RESURFACE_ENABLED가 "true"일 때만. 단계적 배포 중엔 사람이 resurfaceLimit로 수동 호출한다
		if (
			!isManual &&
			this.config.get("RESURFACE_ENABLED", { infer: true }) !== "true"
		) {
			return {
				status: "ok",
				disabled: true,
				sent: 0,
				holdout: 0,
				skipped: 0,
				failed: 0,
			};
		}

		const { startUtc, endUtc, weekStart } = getCompletedWeekRange(now);
		const remainingCap = Math.max(
			0,
			RESURFACE_DAILY_CAP -
				(await this.store.countResurfaceSentSince(getKstDayStart(now))),
		);
		let sent = 0;
		let holdout = 0;
		let skipped = 0;
		let failed = 0;
		let consecutiveFailures = 0;

		if (remainingCap === 0) {
			return { status: "ok", capped: true, sent, holdout, skipped, failed };
		}

		let candidates = (
			await this.store.findResurfaceCandidates(weekStart, startUtc, endUtc)
		).filter((row) => !options.userId || row.user_id === options.userId);

		candidates =
			options.resurfaceLimit !== undefined
				? takeMostRecentAuthors(candidates, options.resurfaceLimit)
				: orderByWeekSeed(candidates, weekStart);

		const settings = await this.store.findSettings(
			candidates.map((row) => row.user_id),
		);
		const cutoff = new Date(now.getTime() - RESURFACE_MIN_AGE_DAYS * DAY_MS);
		let capped = false;

		for (const { user_id: userId } of candidates) {
			if (sent >= remainingCap) {
				capped = true;
				break;
			}

			if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
				this.logger.error(
					`resurface 연속 발송 실패로 중단: ${consecutiveFailures}회`,
				);
				break;
			}

			try {
				const settingEmail = settings.get(userId)?.weeklyReportEmail;
				const email = isValidEmail(settingEmail?.trim())
					? (settingEmail as string).trim()
					: this.pickEmail(
							null,
							(await this.store.findLoginEmails([userId])).get(userId),
						);

				if (!email) {
					skipped++;
					continue;
				}

				const [refs, excludeIds] = await Promise.all([
					this.store.findResurfaceMemoRefs(userId, cutoff),
					this.store.findSentResurfaceMemoIds(userId),
				]);
				const picked = pickResurfaceMemos({
					candidates: refs,
					excludeIds,
					now,
					seed: `${userId}:${weekStart}`,
				});

				// 보낼 메모가 없는 사람은 발송군·대조군 어디에도 넣지 않는다 (두 군의 자격을 같게 유지)
				if (picked.length === 0) {
					skipped++;
					continue;
				}

				const memoIds = picked.map((memo) => memo.id);

				if (isHoldoutUser(userId)) {
					const outcome = await this.record({
						userId,
						weekStart,
						email,
						isTest: false,
						status: "holdout",
						kind: "resurface",
						variant: "holdout",
						memoIds,
					});

					if (outcome === "duplicate") {
						skipped++;
					} else if (outcome === "failed") {
						failed++;
					} else {
						holdout++;
					}

					continue;
				}

				const memos = await this.store.findMemosByIds(userId, memoIds);

				if (memos.length === 0) {
					skipped++;
					continue;
				}

				try {
					const unsubscribe = this.buildUnsubscribeLinks(userId);

					await this.resend.send({
						from: SENDER,
						to: email,
						replyTo: REPLY_TO,
						subject: buildResurfaceSubject({ memos, now, isTest: false }),
						html: buildResurfaceHtml({
							memos,
							isTest: false,
							unsubscribeUrl: unsubscribe.pageUrl,
							trackLink: this.createTrackLink({
								userId,
								weekStart,
								kind: "resurface",
							}),
						}),
						headers: this.unsubscribeHeaders(unsubscribe),
					});
				} catch (error) {
					this.logger.error(
						`resurface 발송 실패 (user ${userId}): ${errorMessage(error)}`,
					);
					failed++;
					consecutiveFailures++;
					await this.recordFailure({
						userId,
						weekStart,
						email,
						isTest: false,
						status: "failed",
						kind: "resurface",
					});
					continue;
				}

				consecutiveFailures = 0;

				const outcome = await this.record({
					userId,
					weekStart,
					email,
					isTest: false,
					status: "sent",
					kind: "resurface",
					variant: "sent",
					memoIds: memos.map((memo) => memo.id),
				});

				if (outcome === "duplicate") {
					skipped++;
					continue;
				}

				sent++;
			} catch (error) {
				this.logger.error(
					`resurface 처리 실패 (user ${userId}): ${errorMessage(error)}`,
				);
				failed++;
			}
		}

		return { status: "ok", sent, holdout, skipped, failed, capped };
	}

	/** 받을 주소. 설정에 넣은 주소가 없거나 형식이 틀리면 로그인 이메일로 보낸다 */
	private pickEmail(
		settingEmail: string | null | undefined,
		loginEmail: string | null | undefined,
	) {
		const trimmed = settingEmail?.trim();

		if (isValidEmail(trimmed)) {
			return trimmed;
		}

		const login = loginEmail?.trim();

		return isValidEmail(login) ? login : null;
	}

	/**
	 * 발송 결과를 기록한다. 같은 주 기록이 이미 있으면 duplicate, 기록에 실패하면 failed.
	 * @description 기록 실패는 발송 성공을 뒤집지 않는다. 메일은 나갔는데 기록이 없으면 재실행 때 중복 발송될 수 있어
	 * 반드시 에러 로그로 드러낸다. 대조군 기록(메일을 안 보낸 쪽)은 호출 쪽이 failed를 실패로 센다.
	 */
	private async record(entry: ReportLogEntry) {
		try {
			return await this.store.insertLog(entry);
		} catch (error) {
			this.logger.error(
				`발송 기록 저장 실패 (user ${entry.userId}, ${entry.status}): ${errorMessage(error)}`,
			);

			return entry.status === "holdout" ? "failed" : "inserted";
		}
	}

	private async recordFailure(entry: ReportLogEntry) {
		try {
			await this.store.insertLog(entry);
		} catch (error) {
			this.logger.error(
				`실패 기록 저장 실패 (user ${entry.userId}): ${errorMessage(error)}`,
			);
		}
	}

	private get tokenSecret() {
		return this.config.get("UNSUBSCRIBE_SECRET", { infer: true });
	}

	private get webUrl() {
		return readWebUrl(this.config.get("WEB_URL", { infer: true }));
	}

	private buildUnsubscribeLinks(userId: string) {
		const token = encodeURIComponent(
			signUnsubscribeToken(userId, this.tokenSecret),
		);

		return {
			/** 푸터·List-Unsubscribe 두 번째 항목: 웹 확인 페이지 */
			pageUrl: `${this.webUrl}/ko/unsubscribe?token=${token}`,
			/** List-Unsubscribe 첫 항목: One-Click POST를 받는 API 서버 */
			oneClickUrl: `${API_URL}/weekly-report/unsubscribe?token=${token}`,
		};
	}

	/** RFC 8058 One-Click: 메일 클라이언트의 "구독 취소" 버튼이 POST로 바로 부른다 */
	private unsubscribeHeaders(links: { pageUrl: string; oneClickUrl: string }) {
		return {
			"List-Unsubscribe": `<${links.oneClickUrl}>, <${links.pageUrl}>`,
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
		};
	}

	/** 메일 안의 우리 링크를 API 서버의 클릭 기록(/weekly-report/click) 경유 URL로 바꾸는 함수 */
	private createTrackLink({
		userId,
		weekStart,
		kind,
	}: {
		userId: string;
		weekStart: string;
		kind: ReportKind;
	}): TrackLink {
		return (destination, position) => {
			const token = signClickToken(
				{ userId, weekStart, kind, position, destination },
				this.tokenSecret,
			);

			return `${API_URL}/weekly-report/click?t=${encodeURIComponent(token)}`;
		};
	}
}
