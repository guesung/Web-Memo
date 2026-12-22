import type { ConfigService } from "@nestjs/config";
import type { Mock } from "vitest";
import { TEST_ENV } from "../../test/testEnv.js";
import type { Env } from "../config/env.validation.js";
import type { ResendService } from "../mail/resend.service.js";
import { isHoldoutUser, RESURFACE_DAILY_CAP } from "./resurface.js";
import { getCompletedWeekRange } from "./week-range.js";
import {
	JobBusyError,
	WeeklyMemoReportService,
} from "./weekly-memo-report.service.js";
import type { WeeklyMemoReportStore } from "./weekly-memo-report.store.js";

// 2026-11-21(토) 11:00 KST 이후. 직전에 끝난 기간은 2026-11-14(토) 10:00 ~ 11-21(토) 10:00 KST
const NOW = new Date("2026-11-21T03:00:00Z");
const WEEK = getCompletedWeekRange(NOW);

const uuid = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const findUser = (holdout: boolean) => {
	for (let n = 1; ; n++) {
		if (isHoldoutUser(uuid(n)) === holdout) {
			return uuid(n);
		}
	}
};
const MEMO = {
	title: "글",
	url: "https://example.com/a",
	memo: "본문",
	created_at: "2026-11-15T01:00:00.000Z",
};

type StoreMocks = Record<keyof WeeklyMemoReportStore, Mock>;

const createService = (
	storeOverrides: Partial<StoreMocks> = {},
	env: Record<string, string | undefined> = {},
) => {
	const store: StoreMocks = {
		findWeekAuthorIds: vi.fn(async () => []),
		findWeekMemosByUser: vi.fn(async () => new Map()),
		findSettings: vi.fn(async () => new Map()),
		findAlreadySentUserIds: vi.fn(async () => new Set()),
		findLoginEmails: vi.fn(async () => new Map()),
		findResurfaceCandidates: vi.fn(async () => []),
		countResurfaceSentSince: vi.fn(async () => 0),
		findResurfaceMemoRefs: vi.fn(async () => []),
		findSentResurfaceMemoIds: vi.fn(async () => new Set()),
		findMemosByIds: vi.fn(async () => []),
		hasTestLogSince: vi.fn(async () => false),
		insertLog: vi.fn(async () => "inserted"),
		...storeOverrides,
	};
	const resend = { isConfigured: true, send: vi.fn() as Mock };
	const config = {
		get: (key: string) =>
			({ ...TEST_ENV, ...env })[key as keyof typeof TEST_ENV],
	};
	const service = new WeeklyMemoReportService(
		config as unknown as ConfigService<Env, true>,
		store as unknown as WeeklyMemoReportStore,
		resend as unknown as ResendService,
	);

	return { service, store, resend };
};

describe("WeeklyMemoReportService.runRegular", () => {
	const A = uuid(1);
	const B = uuid(2);
	const C = uuid(3);

	const withAuthors = (overrides: Partial<StoreMocks> = {}) =>
		createService({
			findWeekAuthorIds: vi.fn(async () => [A, B, C]),
			findWeekMemosByUser: vi.fn(
				async () =>
					new Map([
						[A, [MEMO]],
						[B, [MEMO, MEMO]],
						[C, [MEMO]],
					]),
			),
			findLoginEmails: vi.fn(
				async () =>
					new Map<string, string | null>([
						[A, "a@example.com"],
						[B, "b@example.com"],
						[C, null],
					]),
			),
			...overrides,
		});

	it("기간 끝(미포함)보다 1ms 앞까지 조회하고, 기간 키(weekStart)로 기록한다", async () => {
		const { service, store } = withAuthors();

		await service.runRegular({}, NOW);

		expect(store.findWeekAuthorIds).toHaveBeenCalledWith(
			WEEK.startUtc,
			new Date(WEEK.endUtc.getTime() - 1),
		);
		expect(store.insertLog).toHaveBeenCalledWith(
			expect.objectContaining({ weekStart: WEEK.weekStart, status: "sent" }),
		);
	});

	it("로그인 이메일로 보내고, 이메일이 없는 사용자는 건너뛴다", async () => {
		const { service, resend } = withAuthors();

		const result = await service.runRegular({}, NOW);

		expect(result).toEqual({ status: "ok", sent: 2, skipped: 1, failed: 0 });
		expect(resend.send.mock.calls.map(([mail]) => mail.to)).toEqual([
			"a@example.com",
			"b@example.com",
		]);
	});

	it("설정에 넣은 주소가 유효하면 그 주소로 보내고 로그인 이메일을 조회하지 않는다", async () => {
		const { service, resend, store } = withAuthors({
			findWeekAuthorIds: vi.fn(async () => [A]),
			findSettings: vi.fn(
				async () =>
					new Map([
						[
							A,
							{
								userId: A,
								weeklyReportEnabled: true,
								weeklyReportEmail: " custom@example.com ",
							},
						],
					]),
			),
		});

		await service.runRegular({}, NOW);

		expect(resend.send.mock.calls[0][0].to).toBe("custom@example.com");
		expect(store.findLoginEmails).toHaveBeenCalledWith([]);
	});

	it("수신을 끈 사용자와 이번 주 이미 보낸 사용자는 보내지 않는다(재시도 멱등)", async () => {
		const { service, resend } = withAuthors({
			findSettings: vi.fn(
				async () =>
					new Map([
						[
							A,
							{
								userId: A,
								weeklyReportEnabled: false,
								weeklyReportEmail: null,
							},
						],
					]),
			),
			findAlreadySentUserIds: vi.fn(async () => new Set([B])),
		});

		const result = await service.runRegular({}, NOW);

		expect(result).toEqual({ status: "ok", sent: 0, skipped: 3, failed: 0 });
		expect(resend.send).not.toHaveBeenCalled();
	});

	it("weekStart를 주면 그 기간으로, userId를 주면 그 사용자만 처리한다", async () => {
		const { service, store, resend } = withAuthors();

		await service.runRegular({ weekStart: "2026-11-07", userId: B }, NOW);

		expect(store.findWeekAuthorIds.mock.calls[0][0]).toEqual(
			new Date("2026-11-07T01:00:00.000Z"),
		);
		expect(resend.send).toHaveBeenCalledTimes(1);
		expect(resend.send.mock.calls[0][0].to).toBe("b@example.com");
	});

	it("발송이 실패하면 failed 기록을 남기고 다음 사용자를 계속 보낸다", async () => {
		const { service, resend, store } = withAuthors();

		resend.send.mockRejectedValueOnce(new Error("resend down"));

		const result = await service.runRegular({}, NOW);

		expect(result).toEqual({ status: "ok", sent: 1, skipped: 1, failed: 1 });
		expect(store.insertLog).toHaveBeenCalledWith(
			expect.objectContaining({ userId: A, status: "failed" }),
		);
		expect(store.insertLog).toHaveBeenCalledWith(
			expect.objectContaining({ userId: B, status: "sent" }),
		);
	});

	it("sent 기록이 유니크 충돌이면 중복 집계하지 않고 skipped로 센다", async () => {
		const { service } = withAuthors({
			insertLog: vi.fn(async () => "duplicate"),
		});

		const result = await service.runRegular({}, NOW);

		expect(result).toEqual({ status: "ok", sent: 0, skipped: 3, failed: 0 });
	});

	it("메일은 나갔는데 기록 저장이 실패하면 발송은 성공으로 센다(에러는 로그로 드러낸다)", async () => {
		const { service } = withAuthors({
			insertLog: vi.fn(async () => {
				throw new Error("db down");
			}),
		});

		const result = await service.runRegular({}, NOW);

		expect(result).toEqual({ status: "ok", sent: 2, skipped: 1, failed: 0 });
	});

	it("메일에 수신 거부 헤더와 클릭 추적 링크를 담는다", async () => {
		const { service, resend } = withAuthors({
			findWeekAuthorIds: vi.fn(async () => [A]),
		});

		await service.runRegular({}, NOW);

		const mail = resend.send.mock.calls[0][0];

		expect(mail.from).toBe("웹 메모 <hello@webmemo.xyz>");
		expect(mail.headers["List-Unsubscribe"]).toContain(
			"https://api.webmemo.xyz/weekly-report/unsubscribe?token=",
		);
		expect(mail.headers["List-Unsubscribe"]).toContain(
			`${TEST_ENV.WEB_URL}/ko/unsubscribe?token=`,
		);
		expect(mail.headers["List-Unsubscribe-Post"]).toBe(
			"List-Unsubscribe=One-Click",
		);
		expect(mail.html).toContain(
			"https://api.webmemo.xyz/weekly-report/click?t=",
		);
	});

	it("이미 실행 중이면 두 번째 호출은 JobBusyError로 거절한다", async () => {
		let release: () => void = () => {};
		const { service, store } = withAuthors();

		store.findWeekAuthorIds.mockImplementationOnce(
			() =>
				new Promise<string[]>((resolve) => {
					release = () => resolve([]);
				}),
		);

		const first = service.runRegular({}, NOW);

		await expect(service.runRegular({}, NOW)).rejects.toThrow(JobBusyError);

		release();
		await first;
		await expect(service.runRegular({}, NOW)).resolves.toBeDefined();
	});

	it("실행이 실패해도 잠금이 풀려 다음 호출이 돈다", async () => {
		const { service, store } = withAuthors();

		store.findWeekAuthorIds.mockRejectedValueOnce(new Error("db down"));

		await expect(service.runRegular({}, NOW)).rejects.toThrow("db down");
		await expect(service.runRegular({}, NOW)).resolves.toBeDefined();
	});
});

describe("WeeklyMemoReportService.runResurface", () => {
	const SENDER_USER = findUser(false);
	const HOLDOUT_USER = findUser(true);
	const refs = [
		{ id: 1, created_at: "2026-01-01T00:00:00.000Z" },
		{ id: 2, created_at: "2026-02-01T00:00:00.000Z" },
	];
	const candidate = (userId: string) => ({
		user_id: userId,
		last_memo_at: "2026-01-02T00:00:00.000Z",
	});
	const setup = (
		overrides: Partial<StoreMocks> = {},
		env: Record<string, string | undefined> = { RESURFACE_ENABLED: "true" },
	) =>
		createService(
			{
				findResurfaceCandidates: vi.fn(async () => [
					candidate(SENDER_USER),
					candidate(HOLDOUT_USER),
				]),
				findLoginEmails: vi.fn(
					async (ids: string[]) =>
						new Map(ids.map((id) => [id, `${id}@example.com`])),
				),
				findResurfaceMemoRefs: vi.fn(async () => refs),
				findMemosByIds: vi.fn(async () => [{ id: 1, ...MEMO }]),
				...overrides,
			},
			env,
		);

	it("RESURFACE_ENABLED가 true가 아니면 크론 실행은 아무것도 하지 않는다", async () => {
		const { service, store, resend } = setup({}, {});

		await expect(service.runResurface({}, NOW)).resolves.toEqual({
			status: "ok",
			disabled: true,
			sent: 0,
			holdout: 0,
			skipped: 0,
			failed: 0,
		});
		expect(store.findResurfaceCandidates).not.toHaveBeenCalled();
		expect(resend.send).not.toHaveBeenCalled();
	});

	it("resurfaceLimit를 주면 RESURFACE_ENABLED 없이도 최근 작성 순 N명만 실행한다", async () => {
		const { service, resend } = setup({}, {});

		const result = await service.runResurface({ resurfaceLimit: 1 }, NOW);

		expect(result.disabled).toBeUndefined();
		expect(resend.send.mock.calls.length + (result.holdout ?? 0)).toBe(1);
	});

	it("발송군에게는 resurface 메일을 보내고 sent 기록(variant sent·memoIds)을 남긴다", async () => {
		const { service, resend, store } = setup({
			findResurfaceCandidates: vi.fn(async () => [candidate(SENDER_USER)]),
		});

		const result = await service.runResurface({}, NOW);

		expect(result).toMatchObject({
			status: "ok",
			sent: 1,
			holdout: 0,
			capped: false,
		});
		expect(resend.send.mock.calls[0][0].to).toBe(`${SENDER_USER}@example.com`);
		expect(store.insertLog).toHaveBeenCalledWith(
			expect.objectContaining({
				userId: SENDER_USER,
				weekStart: WEEK.weekStart,
				status: "sent",
				kind: "resurface",
				variant: "sent",
				memoIds: [1],
			}),
		);
	});

	it("대조군은 메일 없이 holdout 기록만 남긴다", async () => {
		const { service, resend, store } = setup({
			findResurfaceCandidates: vi.fn(async () => [candidate(HOLDOUT_USER)]),
		});

		const result = await service.runResurface({}, NOW);

		expect(result).toMatchObject({ sent: 0, holdout: 1 });
		expect(resend.send).not.toHaveBeenCalled();
		expect(store.insertLog).toHaveBeenCalledWith(
			expect.objectContaining({
				status: "holdout",
				variant: "holdout",
				kind: "resurface",
			}),
		);
	});

	it("보낼 메모가 없으면 발송군·대조군 어디에도 기록하지 않는다", async () => {
		const { service, store } = setup({
			findResurfaceMemoRefs: vi.fn(async () => []),
		});

		const result = await service.runResurface({}, NOW);

		expect(result).toMatchObject({ sent: 0, holdout: 0, skipped: 2 });
		expect(store.insertLog).not.toHaveBeenCalled();
	});

	it("오늘 상한을 이미 채웠으면 후보를 조회하지 않고 capped로 끝낸다", async () => {
		const { service, store } = setup({
			countResurfaceSentSince: vi.fn(async () => RESURFACE_DAILY_CAP),
		});

		const result = await service.runResurface({}, NOW);

		expect(result).toMatchObject({ status: "ok", capped: true, sent: 0 });
		expect(store.findResurfaceCandidates).not.toHaveBeenCalled();
	});

	it("발송이 연속 5번 실패하면 남은 후보를 두드리지 않고 멈춘다", async () => {
		const senders = Array.from({ length: 8 }, (_, index) =>
			uuid(100 + index),
		).filter((id) => !isHoldoutUser(id));
		const { service, resend } = setup({
			findResurfaceCandidates: vi.fn(async () => senders.map(candidate)),
		});

		resend.send.mockRejectedValue(new Error("quota"));

		const result = await service.runResurface({}, NOW);

		expect(resend.send).toHaveBeenCalledTimes(Math.min(5, senders.length));
		expect(result.failed).toBe(Math.min(5, senders.length));
	});
});

describe("WeeklyMemoReportService.sendTest", () => {
	const USER = { id: uuid(7), email: "me@example.com" };
	// 2026-11-21(토) 11:00 KST 이후 → 진행 중인 기간은 11-21(토) 10:00 KST부터
	const CURRENT_WEEK_START = new Date("2026-11-21T01:00:00Z");

	it("report: 이번 기간 메모로 [테스트] 메일을 로그인 이메일에 보내고 테스트 기록을 남긴다", async () => {
		const { service, store, resend } = createService({
			findWeekMemosByUser: vi.fn(async () => new Map([[USER.id, [MEMO]]])),
		});

		await expect(service.sendTest(USER, "report", NOW)).resolves.toEqual({
			status: "ok",
			email: "me@example.com",
		});

		expect(store.findWeekMemosByUser).toHaveBeenCalledWith(
			[USER.id],
			CURRENT_WEEK_START,
			NOW,
		);
		expect(resend.send).toHaveBeenCalledTimes(1);
		expect(resend.send.mock.calls[0]?.[0]).toMatchObject({
			to: "me@example.com",
			subject: "[테스트] 이번 주에 남긴 메모 1개",
		});
		expect(store.insertLog).toHaveBeenCalledWith(
			expect.objectContaining({
				userId: USER.id,
				isTest: true,
				status: "sent",
				weekStart: "2026-11-21",
			}),
		);
	});

	it("설정에 넣은 주소가 유효하면 그 주소로 보낸다", async () => {
		const { service, resend } = createService({
			findSettings: vi.fn(
				async () =>
					new Map([
						[
							USER.id,
							{
								userId: USER.id,
								weeklyReportEnabled: false,
								weeklyReportEmail: " other@example.com ",
							},
						],
					]),
			),
		});

		await expect(service.sendTest(USER, "report", NOW)).resolves.toMatchObject({
			email: "other@example.com",
		});
		expect(resend.send.mock.calls[0]?.[0]).toMatchObject({
			to: "other@example.com",
		});
	});

	it("메모가 없는 주에도 보낸다(빈 주 안내가 담긴 테스트 메일)", async () => {
		const { service, resend } = createService();

		await service.sendTest(USER, "report", NOW);

		expect(resend.send.mock.calls[0]?.[0].subject).toBe(
			"[테스트] 이번 주에 남긴 메모 0개",
		);
	});

	it("60초 안에 테스트 기록이 있으면 발송 없이 rate_limited", async () => {
		const { service, store, resend } = createService({
			hasTestLogSince: vi.fn(async () => true),
		});

		await expect(service.sendTest(USER, "report", NOW)).rejects.toMatchObject({
			code: "rate_limited",
		});
		expect(store.hasTestLogSince).toHaveBeenCalledWith(
			USER.id,
			new Date(NOW.getTime() - 60_000),
		);
		expect(resend.send).not.toHaveBeenCalled();
		expect(store.insertLog).not.toHaveBeenCalled();
	});

	it("같은 사용자의 동시 요청은 하나만 보낸다(더블 클릭)", async () => {
		const { service, resend } = createService();
		let release: () => void = () => {};

		resend.send.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		);

		const first = service.sendTest(USER, "report", NOW);
		// 첫 요청이 발송 단계에 들어갈 때까지 기다린다
		await vi.waitFor(() => expect(resend.send).toHaveBeenCalled());

		await expect(service.sendTest(USER, "report", NOW)).rejects.toMatchObject({
			code: "rate_limited",
		});

		release();
		await expect(first).resolves.toMatchObject({ status: "ok" });
		expect(resend.send).toHaveBeenCalledTimes(1);

		// 끝나면 풀려서(기록 기준 제한은 DB가 맡는다) 다시 시도할 수 있다
		resend.send.mockResolvedValue(undefined);
		await expect(service.sendTest(USER, "report", NOW)).resolves.toMatchObject({
			status: "ok",
		});
	});

	it("받을 주소가 없으면 invalid_email", async () => {
		const { service, resend } = createService();

		for (const email of [null, "not-an-email"]) {
			await expect(
				service.sendTest({ id: USER.id, email }, "report", NOW),
			).rejects.toMatchObject({ code: "invalid_email" });
		}

		expect(resend.send).not.toHaveBeenCalled();
	});

	it("발송이 실패하면 failed 테스트 기록을 남기고 send_failed", async () => {
		const { service, store, resend } = createService();

		resend.send.mockRejectedValue(new Error("quota"));

		await expect(service.sendTest(USER, "report", NOW)).rejects.toMatchObject({
			code: "send_failed",
		});
		expect(store.insertLog).toHaveBeenCalledWith(
			expect.objectContaining({ isTest: true, status: "failed" }),
		);
	});

	it("발송은 됐지만 기록이 실패해도 성공으로 답한다(에러는 로그로 남는다)", async () => {
		const { service } = createService({
			insertLog: vi.fn(async () => {
				throw new Error("db down");
			}),
		});

		await expect(service.sendTest(USER, "report", NOW)).resolves.toMatchObject({
			status: "ok",
		});
	});

	it("resurface: 예전 메모를 골라 보내고, 이전 발송 기록으로 제외하지 않는다", async () => {
		const refs = [
			{ id: 1, created_at: "2026-09-01T00:00:00.000Z" },
			{ id: 2, created_at: "2026-09-02T00:00:00.000Z" },
		];
		const { service, store, resend } = createService({
			findResurfaceMemoRefs: vi.fn(async () => refs),
			findMemosByIds: vi.fn(async () => [
				{ ...MEMO, id: 1, created_at: refs[0]?.created_at ?? null },
			]),
		});

		await expect(
			service.sendTest(USER, "resurface", NOW),
		).resolves.toMatchObject({ status: "ok", email: "me@example.com" });

		expect(store.findSentResurfaceMemoIds).not.toHaveBeenCalled();
		expect(resend.send.mock.calls[0]?.[0].subject).toMatch(/^\[테스트\]/);
		expect(store.insertLog).toHaveBeenCalledWith(
			expect.objectContaining({
				isTest: true,
				status: "sent",
				kind: "resurface",
				variant: "sent",
				memoIds: [1],
			}),
		);
	});

	it("resurface: 보낼 예전 메모가 없으면 no_resurface_memos", async () => {
		const { service, resend } = createService();

		await expect(
			service.sendTest(USER, "resurface", NOW),
		).rejects.toMatchObject({ code: "no_resurface_memos" });
		expect(resend.send).not.toHaveBeenCalled();
	});
});
