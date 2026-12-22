import { InvalidInputError } from "../common/db-errors.js";
import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { NotificationSchedulesStore } from "./notification-schedules.store.js";
import { NotificationSettingsStore } from "./notification-settings.store.js";
import { PushTokensStore } from "./push-tokens.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

const createPrisma = (rows: unknown[] = []) => {
	const queryRaw = vi.fn(async (_sql: Sql) => rows);
	const executeRaw = vi.fn(async (_sql: Sql) => 1);

	return {
		prisma: {
			$queryRaw: queryRaw,
			$executeRaw: executeRaw,
		} as unknown as PrismaService,
		queryRaw,
		executeRaw,
	};
};

const sqlOf = (mock: { mock: { calls: unknown[][] } }) =>
	mock.mock.calls.at(-1)?.[0] as Sql;

describe("NotificationSettingsStore", () => {
	it("find: 내 행의 timezone만 읽고, 없으면 null", async () => {
		const { prisma, queryRaw } = createPrisma();
		const store = new NotificationSettingsStore(prisma);

		await expect(store.find(USER_ID)).resolves.toBeNull();
		expect(sqlOf(queryRaw).values).toEqual([USER_ID]);
		expect(normalize(sqlOf(queryRaw).text)).toContain("s.user_id = $1::uuid");
	});

	it("upsertTimezone: 사용자·시간대만 받고 갱신 시각은 DB 시각이다", async () => {
		const { prisma, executeRaw } = createPrisma();

		await new NotificationSettingsStore(prisma).upsertTimezone(
			USER_ID,
			"Asia/Seoul",
		);

		expect(sqlOf(executeRaw).values).toEqual([USER_ID, "Asia/Seoul"]);
		expect(normalize(sqlOf(executeRaw).text)).toContain("now()");
		expect(normalize(sqlOf(executeRaw).text)).toContain(
			"on conflict (user_id) do update",
		);
	});
});

describe("PushTokensStore", () => {
	it("upsert: 충돌한 토큰은 내 것일 때만 바꾸고, 바뀌지 않았으면 false", async () => {
		const { prisma, queryRaw } = createPrisma([]);
		const store = new PushTokensStore(prisma);

		await expect(
			store.upsert(USER_ID, "ExponentPushToken[a]", "ios"),
		).resolves.toBe(false);
		expect(normalize(sqlOf(queryRaw).text)).toContain(
			"on conflict (token) do update set platform = excluded.platform, updated_at = excluded.updated_at where t.user_id = $4::uuid",
		);
		expect(sqlOf(queryRaw).values).toEqual([
			USER_ID,
			"ExponentPushToken[a]",
			"ios",
			USER_ID,
		]);
	});

	it("upsert: 저장되면 true", async () => {
		const { prisma } = createPrisma([{ id: 1 }]);

		await expect(
			new PushTokensStore(prisma).upsert(USER_ID, "t", "android"),
		).resolves.toBe(true);
	});

	it("remove: 토큰과 사용자를 함께 조건으로 한다(남의 토큰은 지우지 못한다)", async () => {
		const { prisma, queryRaw } = createPrisma([]);

		await expect(
			new PushTokensStore(prisma).remove(USER_ID, "t"),
		).resolves.toBe(false);
		expect(normalize(sqlOf(queryRaw).text)).toContain(
			"t.token = $1 and t.user_id = $2::uuid",
		);
		expect(sqlOf(queryRaw).values).toEqual(["t", USER_ID]);
	});
});

describe("NotificationSchedulesStore", () => {
	it("list: 내 행만, 시각 오름차순으로 읽는다", async () => {
		const { prisma, queryRaw } = createPrisma([
			{ row: { id: 1, notifyTime: "08:00:00", isEnabled: true } },
		]);

		await expect(
			new NotificationSchedulesStore(prisma).list(USER_ID),
		).resolves.toEqual([{ id: 1, notifyTime: "08:00:00", isEnabled: true }]);
		expect(sqlOf(queryRaw).values).toEqual([USER_ID]);
		expect(normalize(sqlOf(queryRaw).text)).toContain(
			'order by s."notifyTime" asc, s.id asc',
		);
	});

	it("insert: 소유자는 인자의 사용자다", async () => {
		const { prisma, executeRaw } = createPrisma();

		await new NotificationSchedulesStore(prisma).insert(USER_ID, "08:30");

		expect(sqlOf(executeRaw).values).toEqual([USER_ID, "08:30"]);
	});

	it("update: 보낸 필드만 바꾸고 id와 사용자를 함께 조건으로 한다", async () => {
		const { prisma, executeRaw } = createPrisma();
		const store = new NotificationSchedulesStore(prisma);

		await store.update(USER_ID, 4, { isEnabled: false });
		expect(normalize(sqlOf(executeRaw).text)).toBe(
			'update memo.notification_schedule set "isEnabled" = $1 where id = $2::bigint and user_id = $3::uuid',
		);
		expect(sqlOf(executeRaw).values).toEqual([false, "4", USER_ID]);

		await store.update(USER_ID, 4, { notifyTime: "09:00", isEnabled: true });
		expect(sqlOf(executeRaw).values).toEqual(["09:00", true, "4", USER_ID]);
	});

	it("update: 바꿀 필드가 없으면 쿼리하지 않고 InvalidInputError", async () => {
		const { prisma, executeRaw } = createPrisma();

		await expect(
			new NotificationSchedulesStore(prisma).update(USER_ID, 4, {}),
		).rejects.toBeInstanceOf(InvalidInputError);
		expect(executeRaw).not.toHaveBeenCalled();
	});

	it("remove: id와 사용자를 함께 조건으로 한다", async () => {
		const { prisma, executeRaw } = createPrisma();

		await new NotificationSchedulesStore(prisma).remove(USER_ID, 4);

		expect(sqlOf(executeRaw).values).toEqual(["4", USER_ID]);
		expect(normalize(sqlOf(executeRaw).text)).toContain("user_id = $2::uuid");
	});
});
