import { InvalidInputError } from "../common/db-errors.js";
import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { SettingsStore } from "./settings.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";
const OTHER_ID = "99999999-8888-4777-8666-555555555555";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

const createStore = (rows: unknown[] = []) => {
	const queryRaw = vi.fn(async (_sql: Sql) => rows);

	return {
		store: new SettingsStore({
			$queryRaw: queryRaw,
		} as unknown as PrismaService),
		queryRaw,
	};
};

const lastSql = (queryRaw: ReturnType<typeof createStore>["queryRaw"]) =>
	queryRaw.mock.calls.at(-1)?.[0] as Sql;

describe("SettingsStore", () => {
	it("find: 내 행만 읽고, 없으면 null", async () => {
		const { store, queryRaw } = createStore();

		await expect(store.find(USER_ID)).resolves.toBeNull();
		expect(lastSql(queryRaw).values).toEqual([USER_ID]);
		expect(normalize(lastSql(queryRaw).text)).toContain(
			"where s.user_id = $1::uuid",
		);
	});

	it("upsert: 소유자를 토큰의 사용자로 덮고, 보낸 필드만 덮어쓰며, id·user_id 요청 값은 무시한다", async () => {
		const { store, queryRaw } = createStore([{ row: { id: 1 } }]);

		await expect(
			store.upsert(USER_ID, {
				show_summary: false,
				user_id: OTHER_ID,
				id: 9,
			} as never),
		).resolves.toEqual({ id: 1 });

		expect(JSON.parse(lastSql(queryRaw).values[0] as string)).toEqual({
			show_summary: false,
			user_id: USER_ID,
		});
		expect(normalize(lastSql(queryRaw).text)).toContain(
			'on conflict (user_id) do update set "show_summary" = excluded."show_summary"',
		);
		expect(lastSql(queryRaw).values).not.toContain(OTHER_ID);
	});

	it("upsert: null(메일 주소 비우기)은 보낸 값이고, 문자열의 NUL은 지운다", async () => {
		const { store, queryRaw } = createStore([{ row: {} }]);

		await store.upsert(USER_ID, { weekly_report_email: null });
		expect(JSON.parse(lastSql(queryRaw).values[0] as string)).toEqual({
			weekly_report_email: null,
			user_id: USER_ID,
		});

		await store.upsert(USER_ID, { weekly_report_email: "a\u0000@b.co" });
		expect(
			JSON.parse(lastSql(queryRaw).values[0] as string).weekly_report_email,
		).toBe("a@b.co");
	});

	it("upsert: 바꿀 필드가 없으면 쿼리하지 않고 InvalidInputError", async () => {
		const { store, queryRaw } = createStore();

		await expect(store.upsert(USER_ID, {})).rejects.toBeInstanceOf(
			InvalidInputError,
		);
		await expect(
			store.upsert(USER_ID, { user_id: OTHER_ID } as never),
		).rejects.toBeInstanceOf(InvalidInputError);
		expect(queryRaw).not.toHaveBeenCalled();
	});
});
