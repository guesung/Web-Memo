import type { ConfigService } from "@nestjs/config";
import type { Mock } from "vitest";
import { TEST_ENV } from "../../test/testEnv.js";
import type { Env } from "../config/env.validation.js";
import {
	DailyArticleReminderService,
	ReminderBusyError,
} from "./daily-article-reminder.service.js";
import type { DailyArticleReminderStore } from "./daily-article-reminder.store.js";
import type { ExpoPushService } from "./expo-push.service.js";

const USER = "11111111-2222-4333-8444-555555555555";
// 2026-10-25 23:00:00Z = KST 08:00 (일요일 아침)
const KST_8AM = new Date("2026-10-25T23:00:00Z");
const MEMO = { id: 7, title: "읽을 글", url: "https://example.com/a" };

type StoreMocks = Record<keyof DailyArticleReminderStore, Mock>;

const createService = (
	storeOverrides: Partial<StoreMocks> = {},
	env: Record<string, string | undefined> = {},
) => {
	const store: StoreMocks = {
		findEnabledSchedules: vi.fn(async () => [
			{ user_id: USER, notifyTime: "08:00:00" },
		]),
		findTimezones: vi.fn(async () => new Map()),
		findRecentLogs: vi.fn(async () => new Map()),
		findNextCandidateMemo: vi.fn(async () => MEMO),
		findTokens: vi.fn(async () => [{ token: "ExponentPushToken[a]" }]),
		deleteToken: vi.fn(async () => undefined),
		insertNotificationLog: vi.fn(async () => "inserted"),
		findSubscribedUserIds: vi.fn(async (ids: string[]) => new Set(ids)),
		hasDigestSentOn: vi.fn(async () => false),
		findDigestCandidates: vi.fn(async () => ({
			count: 2,
			latestTitle: "새 글",
			since: null,
		})),
		insertDigestLog: vi.fn(async () => undefined),
		...storeOverrides,
	};
	const expoPush = {
		send: vi.fn(async () => ({ isSent: true, deadTokens: [] as string[] })),
	};
	const service = new DailyArticleReminderService(
		{
			get: (key: string) =>
				({ ...TEST_ENV, ...env })[key as keyof typeof TEST_ENV],
		} as unknown as ConfigService<Env, true>,
		store as unknown as DailyArticleReminderStore,
		expoPush as unknown as ExpoPushService,
	);

	return { service, store, expoPush };
};

describe("DailyArticleReminderService", () => {
	it("알림 시각 버킷에 든 사용자에게 가장 오래된 위시 글을 푸시하고 기록한다", async () => {
		const { service, store, expoPush } = createService();

		const result = await service.run(KST_8AM);

		expect(result).toEqual({
			status: "success",
			notified: 1,
			skipped: 0,
			failed: 0,
		});
		expect(expoPush.send).toHaveBeenCalledWith(
			[{ token: "ExponentPushToken[a]" }],
			{
				title: "오늘 읽을 글",
				body: MEMO.title,
				data: { url: MEMO.url, memoId: MEMO.id },
			},
		);
		expect(store.insertNotificationLog).toHaveBeenCalledWith({
			userId: USER,
			memoId: MEMO.id,
			notifyTime: "08:00:00",
		});
	});

	it("알림 시각이 아닌 사용자는 건드리지 않는다", async () => {
		const { service, store, expoPush } = createService();

		const result = await service.run(new Date("2026-10-26T03:00:00Z"));

		expect(result).toEqual({
			status: "success",
			notified: 0,
			skipped: 0,
			failed: 0,
		});
		expect(store.findNextCandidateMemo).not.toHaveBeenCalled();
		expect(expoPush.send).not.toHaveBeenCalled();
	});

	it("사용자 시간대 기준으로 버킷을 판단한다", async () => {
		// 23:00Z는 뉴욕(EDT) 19:00이라 08:00 알림은 해당 없고 19:00 알림은 해당한다
		const timezones = vi.fn(async () => new Map([[USER, "America/New_York"]]));
		const morning = createService({ findTimezones: timezones });
		const evening = createService({
			findTimezones: timezones,
			findEnabledSchedules: vi.fn(async () => [
				{ user_id: USER, notifyTime: "19:00:00" },
			]),
		});

		await morning.service.run(KST_8AM);
		await evening.service.run(KST_8AM);

		expect(morning.expoPush.send).not.toHaveBeenCalled();
		expect(evening.expoPush.send).toHaveBeenCalledTimes(1);
	});

	it("같은 알림 시각으로 오늘 이미 보냈으면 건너뛴다(재시도 멱등)", async () => {
		const { service, expoPush } = createService({
			findRecentLogs: vi.fn(
				async () =>
					new Map([
						[
							USER,
							[
								{
									user_id: USER,
									notifyTime: "08:00:00",
									sent_at: "2026-10-25T23:05:00Z",
								},
							],
						],
					]),
			),
		});

		const result = await service.run(KST_8AM);

		expect(result).toMatchObject({ notified: 0, skipped: 1 });
		expect(expoPush.send).not.toHaveBeenCalled();
	});

	it("보낼 위시 글이 없거나 토큰이 없으면 건너뛴다", async () => {
		const noMemo = createService({
			findNextCandidateMemo: vi.fn(async () => null),
		});
		const noToken = createService({ findTokens: vi.fn(async () => []) });

		expect(await noMemo.service.run(KST_8AM)).toMatchObject({
			skipped: 1,
			notified: 0,
		});
		expect(await noToken.service.run(KST_8AM)).toMatchObject({
			skipped: 1,
			notified: 0,
		});
		expect(noToken.expoPush.send).not.toHaveBeenCalled();
	});

	it("푸시가 실패하면 기록하지 않고 failed로 센다(같은 날 다음 버킷에서 다시 시도된다)", async () => {
		const { service, store, expoPush } = createService();

		expoPush.send.mockResolvedValue({ isSent: false, deadTokens: [] });

		const result = await service.run(KST_8AM);

		expect(result).toMatchObject({ notified: 0, failed: 1 });
		expect(store.insertNotificationLog).not.toHaveBeenCalled();
	});

	it("Expo가 죽었다고 알려 준 토큰을 지운다", async () => {
		const { service, store, expoPush } = createService();

		expoPush.send.mockResolvedValue({
			isSent: true,
			deadTokens: ["ExponentPushToken[dead]"],
		});

		await service.run(KST_8AM);

		expect(store.deleteToken).toHaveBeenCalledWith("ExponentPushToken[dead]");
	});

	it("푸시는 나갔는데 기록 저장이 실패하면 발송은 성공으로, 실패도 함께 센다", async () => {
		const { service } = createService({
			insertNotificationLog: vi.fn(async () => {
				throw new Error("db down");
			}),
		});

		await expect(service.run(KST_8AM)).resolves.toMatchObject({
			notified: 1,
			failed: 1,
		});
	});

	it("잘못된 시간대 하나가 나머지 발송을 막지 않는다", async () => {
		const other = "99999999-2222-4333-8444-555555555555";
		const { service, expoPush } = createService({
			findEnabledSchedules: vi.fn(async () => [
				{ user_id: USER, notifyTime: "08:00:00" },
				{ user_id: other, notifyTime: "08:00:00" },
			]),
			findTimezones: vi.fn(async () => new Map([[USER, "Not/AZone"]])),
		});

		const result = await service.run(KST_8AM);

		expect(result).toMatchObject({ notified: 1, failed: 1 });
		expect(expoPush.send).toHaveBeenCalledTimes(1);
	});

	it("묶음 알림은 BLOG_DIGEST_ENABLED가 true일 때만 돌고, 응답에 digest가 붙는다", async () => {
		const off = createService();
		const on = createService({}, { BLOG_DIGEST_ENABLED: "true" });

		expect(await off.service.run(KST_8AM)).not.toHaveProperty("digest");

		const result = await on.service.run(KST_8AM);

		expect(result.digest).toEqual({ notified: 1, skipped: 0, failed: 0 });
		expect(on.store.insertDigestLog).toHaveBeenCalledWith({
			userId: USER,
			sentOn: "2026-10-26",
			articleCount: 2,
		});
	});

	it("묶음 분기가 통째로 실패해도 위시 결과는 돌려준다", async () => {
		const { service } = createService(
			{
				findSubscribedUserIds: vi.fn(async () => {
					throw new Error("db down");
				}),
			},
			{ BLOG_DIGEST_ENABLED: "true" },
		);

		const result = await service.run(KST_8AM);

		expect(result).toMatchObject({ notified: 1, digest: { failed: 1 } });
	});

	it("DB 조회가 실패하면 던진다(호출 쪽이 500으로 바꾼다)", async () => {
		const { service } = createService({
			findEnabledSchedules: vi.fn(async () => {
				throw new Error("db down");
			}),
		});

		await expect(service.run(KST_8AM)).rejects.toThrow("db down");
	});

	it("이미 실행 중이면 두 번째 호출은 ReminderBusyError로 거절한다", async () => {
		let release: () => void = () => {};
		const { service, store } = createService();

		store.findEnabledSchedules.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					release = () => resolve([]);
				}),
		);

		const first = service.run(KST_8AM);

		await expect(service.run(KST_8AM)).rejects.toThrow(ReminderBusyError);

		release();
		await first;
		await expect(service.run(KST_8AM)).resolves.toBeDefined();
	});
});
