import type { PrismaService } from "../prisma/prisma.service.js";
import { DailyArticleReminderStore } from "./daily-article-reminder.store.js";

const USER = "11111111-2222-4333-8444-555555555555";

const createStore = () => {
	const prisma = {
		$queryRaw: vi.fn(),
		notificationSchedule: { findMany: vi.fn() },
		notificationSetting: { findMany: vi.fn() },
		notificationLog: { findMany: vi.fn(), createMany: vi.fn() },
		pushToken: { findMany: vi.fn(), deleteMany: vi.fn() },
		blogSubscription: { findMany: vi.fn() },
		blogDigestLog: { count: vi.fn(), createMany: vi.fn() },
	};

	return {
		prisma,
		store: new DailyArticleReminderStore(prisma as unknown as PrismaService),
	};
};

describe("DailyArticleReminderStore", () => {
	it("time 컬럼(1970-01-01 Date)을 HH:MM:SS 문자열로 바꿔 돌려준다", async () => {
		const { store, prisma } = createStore();

		prisma.notificationSchedule.findMany.mockResolvedValue([
			{ userId: USER, notifyTime: new Date("1970-01-01T08:30:00Z") },
		]);

		await expect(store.findEnabledSchedules()).resolves.toEqual([
			{ user_id: USER, notifyTime: "08:30:00" },
		]);
	});

	it("insertNotificationLog: 유니크 충돌(0건)이면 duplicate, 알림 시각은 time으로 넘긴다", async () => {
		const { store, prisma } = createStore();
		const log = { userId: USER, memoId: 7, notifyTime: "08:00:00" };

		prisma.notificationLog.createMany.mockResolvedValueOnce({ count: 0 });
		prisma.notificationLog.createMany.mockResolvedValueOnce({ count: 1 });

		await expect(store.insertNotificationLog(log)).resolves.toBe("duplicate");
		await expect(store.insertNotificationLog(log)).resolves.toBe("inserted");
		expect(prisma.notificationLog.createMany.mock.calls[0][0]).toMatchObject({
			skipDuplicates: true,
			data: [
				{
					userId: USER,
					memoId: 7n,
					notifyTime: new Date("1970-01-01T08:00:00Z"),
				},
			],
		});
	});

	it("findNextCandidateMemo: 없으면 null, 있으면 id를 number로 바꾼다", async () => {
		const { store, prisma } = createStore();

		prisma.$queryRaw.mockResolvedValueOnce([]);
		prisma.$queryRaw.mockResolvedValueOnce([{ id: 7n, title: "t", url: "u" }]);

		await expect(store.findNextCandidateMemo(USER)).resolves.toBeNull();
		await expect(store.findNextCandidateMemo(USER)).resolves.toEqual({
			id: 7,
			title: "t",
			url: "u",
		});
	});

	it("findDigestCandidates: DB 함수의 jsonb 결과를 그대로 돌려준다", async () => {
		const { store, prisma } = createStore();
		const result = { count: 2, latestTitle: "새 글", since: null };

		prisma.$queryRaw.mockResolvedValue([{ result }]);

		await expect(store.findDigestCandidates(USER)).resolves.toEqual(result);
	});

	it("insertDigestLog: sent_on은 날짜(UTC 자정)로, 충돌은 건너뛴다", async () => {
		const { store, prisma } = createStore();

		prisma.blogDigestLog.createMany.mockResolvedValue({ count: 0 });

		await store.insertDigestLog({
			userId: USER,
			sentOn: "2026-10-26",
			articleCount: 2,
		});

		expect(prisma.blogDigestLog.createMany.mock.calls[0][0]).toMatchObject({
			skipDuplicates: true,
			data: [
				{
					sentOn: new Date("2026-10-26T00:00:00.000Z"),
					blogId: "geeknews",
					articleCount: 2,
				},
			],
		});
	});

	it("빈 사용자 목록이면 DB를 부르지 않는다", async () => {
		const { store, prisma } = createStore();

		await store.findTimezones([]);
		await store.findRecentLogs([], new Date());
		await store.findSubscribedUserIds([]);

		expect(prisma.notificationSetting.findMany).not.toHaveBeenCalled();
		expect(prisma.notificationLog.findMany).not.toHaveBeenCalled();
		expect(prisma.blogSubscription.findMany).not.toHaveBeenCalled();
	});
});
