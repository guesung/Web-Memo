import { InvalidInputError } from "../common/db-errors.js";
import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { CategoriesStore } from "./categories.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";
const OTHER_ID = "99999999-8888-4777-8666-555555555555";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

const createStore = (rows: unknown[] = []) => {
	const queryRaw = vi.fn(async (_sql: Sql) => rows);

	return {
		store: new CategoriesStore({
			$queryRaw: queryRaw,
		} as unknown as PrismaService),
		queryRaw,
	};
};

const lastSql = (queryRaw: ReturnType<typeof createStore>["queryRaw"]) =>
	queryRaw.mock.calls.at(-1)?.[0] as Sql;

describe("CategoriesStore", () => {
	it("모든 쿼리는 현재 사용자로 좁힌다(소유자 확인은 서버 코드가 유일하다)", async () => {
		const { store, queryRaw } = createStore();

		await store.list(USER_ID);
		await store.update(USER_ID, 3, { name: "n" });
		await store.remove(USER_ID, 3);
		await store.upsert(USER_ID, [{ id: 3, name: "n" }]);

		expect(queryRaw).toHaveBeenCalledTimes(4);
		for (const [sql] of queryRaw.mock.calls) {
			expect(sql.values).toContain(USER_ID);
			expect(sql.values).not.toContain(OTHER_ID);
		}
		for (const index of [0, 1, 2]) {
			expect(normalize(queryRaw.mock.calls[index][0].text)).toMatch(
				/user_id = \$\d::uuid/,
			);
		}
		expect(normalize(queryRaw.mock.calls[3][0].text)).toContain(
			"where t.user_id = $2::uuid",
		);
	});

	it("목록은 만든 순서의 역순이고 id로 고정한다", async () => {
		const { store, queryRaw } = createStore([{ row: { id: 1 } }]);

		await expect(store.list(USER_ID)).resolves.toEqual([{ id: 1 }]);
		expect(normalize(lastSql(queryRaw).text)).toContain(
			"order by c.created_at desc, c.id desc",
		);
	});

	it("insert: 이름·색만 받고 소유자는 사용자로 덮는다(user_id·memo_count·id 요청 값은 무시)", async () => {
		const { store, queryRaw } = createStore([{ row: { id: 9 } }]);

		await store.insert(USER_ID, {
			name: "work",
			color: "#fff",
			user_id: OTHER_ID,
			memo_count: 99,
			id: 5,
		} as never);

		expect(JSON.parse(lastSql(queryRaw).values[0] as string)).toEqual({
			name: "work",
			color: "#fff",
			user_id: USER_ID,
		});
	});

	it("insert: 문자열의 NUL을 지운다", async () => {
		const { store, queryRaw } = createStore();

		await store.insert(USER_ID, { name: "a\u0000b" });

		expect(JSON.parse(lastSql(queryRaw).values[0] as string).name).toBe("ab");
	});

	it("update: 바꿀 필드가 없으면 InvalidInputError, id·user_id 요청 값은 무시한다", async () => {
		const { store, queryRaw } = createStore();

		await expect(store.update(USER_ID, 3, {})).rejects.toBeInstanceOf(
			InvalidInputError,
		);
		await expect(
			store.update(USER_ID, 3, { user_id: OTHER_ID, id: 1 } as never),
		).rejects.toBeInstanceOf(InvalidInputError);
		expect(queryRaw).not.toHaveBeenCalled();

		await store.update(USER_ID, 3, { color: null });

		expect(lastSql(queryRaw).values).toEqual([
			JSON.stringify({ color: null }),
			"3",
			USER_ID,
		]);
	});

	it("upsert: 소유자를 덮고, id가 섞이거나 겹치면 거절하며, 빈 배열은 쿼리하지 않는다", async () => {
		const { store, queryRaw } = createStore();

		await expect(store.upsert(USER_ID, [])).resolves.toEqual([]);
		expect(queryRaw).not.toHaveBeenCalled();

		await expect(
			store.upsert(USER_ID, [{ id: 1, name: "a" }, { name: "b" }]),
		).rejects.toBeInstanceOf(InvalidInputError);
		await expect(
			store.upsert(USER_ID, [
				{ id: 1, name: "a" },
				{ id: 1, name: "b" },
			]),
		).rejects.toBeInstanceOf(InvalidInputError);

		await store.upsert(USER_ID, [
			{ id: 1, name: "a", user_id: OTHER_ID } as never,
		]);

		const [row] = JSON.parse(lastSql(queryRaw).values[0] as string);

		expect(row).toEqual({ id: 1, name: "a", user_id: USER_ID });
		expect(normalize(lastSql(queryRaw).text)).toContain(
			'on conflict (id) do update set "name" = excluded."name" where t.user_id = $2::uuid',
		);
	});
});
