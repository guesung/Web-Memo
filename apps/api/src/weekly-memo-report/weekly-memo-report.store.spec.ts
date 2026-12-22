import type { PrismaService } from "../prisma/prisma.service.js";
import { WeeklyMemoReportStore } from "./weekly-memo-report.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";

const createStore = () => {
	const prisma = {
		$queryRaw: vi.fn(),
		setting: { findMany: vi.fn() },
		memo: { findMany: vi.fn() },
		weeklyReportLog: {
			createMany: vi.fn(),
			findMany: vi.fn(),
			count: vi.fn(),
		},
	};

	return {
		prisma,
		store: new WeeklyMemoReportStore(prisma as unknown as PrismaService),
	};
};

describe("WeeklyMemoReportStore", () => {
	describe("insertLog", () => {
		const entry = {
			userId: USER_ID,
			weekStart: "2026-11-14",
			email: "a@example.com",
			isTest: false,
			status: "sent",
		} as const;

		it("유니크 충돌(ON CONFLICT DO NOTHING으로 0건)이면 duplicate", async () => {
			const { store, prisma } = createStore();

			prisma.weeklyReportLog.createMany.mockResolvedValue({ count: 0 });

			await expect(store.insertLog(entry)).resolves.toBe("duplicate");
			expect(prisma.weeklyReportLog.createMany).toHaveBeenCalledWith(
				expect.objectContaining({ skipDuplicates: true }),
			);
		});

		it("기록하면 inserted. date 컬럼은 UTC 자정, memoIds는 bigint로 넘긴다", async () => {
			const { store, prisma } = createStore();

			prisma.weeklyReportLog.createMany.mockResolvedValue({ count: 1 });

			await expect(
				store.insertLog({ ...entry, kind: "resurface", memoIds: [1, 2] }),
			).resolves.toBe("inserted");
			expect(
				prisma.weeklyReportLog.createMany.mock.calls[0][0].data[0],
			).toMatchObject({
				weekStart: new Date("2026-11-14T00:00:00.000Z"),
				kind: "resurface",
				memoIds: [1n, 2n],
			});
		});

		it("DB 오류는 삼키지 않고 던진다", async () => {
			const { store, prisma } = createStore();

			prisma.weeklyReportLog.createMany.mockRejectedValue(new Error("db down"));

			await expect(store.insertLog(entry)).rejects.toThrow("db down");
		});
	});

	it("findSettings: 사용자당 행이 여럿이면 먼저 만든 행(id 오름차순 첫 행)을 쓴다", async () => {
		const { store, prisma } = createStore();

		prisma.setting.findMany.mockResolvedValue([
			{
				id: 1n,
				userId: USER_ID,
				weeklyReportEnabled: false,
				weeklyReportEmail: "a@x.com",
			},
			{
				id: 2n,
				userId: USER_ID,
				weeklyReportEnabled: true,
				weeklyReportEmail: null,
			},
		]);

		const settings = await store.findSettings([USER_ID]);

		expect(settings.get(USER_ID)).toEqual({
			userId: USER_ID,
			weeklyReportEnabled: false,
			weeklyReportEmail: "a@x.com",
		});
		expect(prisma.setting.findMany).toHaveBeenCalledWith(
			expect.objectContaining({ orderBy: { id: "asc" } }),
		);
	});

	it("빈 사용자 목록이면 DB를 부르지 않는다", async () => {
		const { store, prisma } = createStore();

		await store.findSettings([]);
		await store.findAlreadySentUserIds([], "2026-11-14");
		await store.findLoginEmails([]);
		await store.findWeekMemosByUser([], new Date(), new Date());

		expect(prisma.setting.findMany).not.toHaveBeenCalled();
		expect(prisma.weeklyReportLog.findMany).not.toHaveBeenCalled();
		expect(prisma.$queryRaw).not.toHaveBeenCalled();
	});

	it("findSentResurfaceMemoIds: memo_ids가 NULL인 행은 빈 목록으로 본다", async () => {
		const { store, prisma } = createStore();

		prisma.weeklyReportLog.findMany.mockResolvedValue([
			{ memoIds: [1n, 2n] },
			{ memoIds: null },
		]);

		await expect(store.findSentResurfaceMemoIds(USER_ID)).resolves.toEqual(
			new Set([1, 2]),
		);
	});

	it("findWeekMemosByUser: 한 번의 쿼리 결과를 사용자별로 묶고 시각을 ISO 문자열로 바꾼다", async () => {
		const { store, prisma } = createStore();
		const other = "99999999-2222-4333-8444-555555555555";

		prisma.$queryRaw.mockResolvedValue([
			{
				id: 2n,
				user_id: USER_ID,
				title: "b",
				url: "u",
				memo: "m",
				created_at: new Date("2026-11-16T00:00:00Z"),
			},
			{
				id: 1n,
				user_id: USER_ID,
				title: "a",
				url: "u",
				memo: "m",
				created_at: null,
			},
			{
				id: 3n,
				user_id: other,
				title: "c",
				url: "u",
				memo: "m",
				created_at: new Date("2026-11-15T00:00:00Z"),
			},
		]);

		const memos = await store.findWeekMemosByUser(
			[USER_ID, other],
			new Date(),
			new Date(),
		);

		expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
		expect(memos.get(USER_ID)?.map((memo) => memo.title)).toEqual(["b", "a"]);
		expect(memos.get(USER_ID)?.[0]?.created_at).toBe(
			"2026-11-16T00:00:00.000Z",
		);
		expect(memos.get(USER_ID)?.[1]?.created_at).toBeNull();
		expect(memos.get(other)).toHaveLength(1);
	});
});
