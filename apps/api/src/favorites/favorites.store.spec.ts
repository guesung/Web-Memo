import { InvalidInputError } from "../common/db-errors.js";
import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { FavoritesStore } from "./favorites.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";
const OTHER_ID = "99999999-8888-4777-8666-555555555555";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

const createStore = (rows: unknown[] = []) => {
	const queryRaw = vi.fn(async (_sql: Sql) => rows);
	const executeRaw = vi.fn(async (_sql: Sql) => 1);

	return {
		store: new FavoritesStore({
			$queryRaw: queryRaw,
			$executeRaw: executeRaw,
		} as unknown as PrismaService),
		queryRaw,
		executeRaw,
	};
};

const lastCall = (mock: { mock: { calls: unknown[][] } }) =>
	mock.mock.calls.at(-1)?.[0] as Sql;

describe("FavoritesStore", () => {
	it("모든 쿼리는 현재 사용자로 좁힌다(소유자 확인은 서버 코드가 유일하다)", async () => {
		const { store, queryRaw, executeRaw } = createStore();

		await store.list(USER_ID);
		await store.findByUrl(USER_ID, "https://a.com/p");
		await store.update(USER_ID, 3, {
			url: "https://a.com/q",
			title: "t",
			previousUrl: "https://a.com/p",
		});
		await store.removeByUrl(USER_ID, "https://a.com/p");
		await store.removeById(USER_ID, 3);

		for (const [sql] of [...queryRaw.mock.calls, ...executeRaw.mock.calls]) {
			expect(normalize(sql.text)).toMatch(/user_id = \$\d::uuid/);
			expect(sql.values).toContain(USER_ID);
			expect(sql.values).not.toContain(OTHER_ID);
		}
		expect(queryRaw.mock.calls.length + executeRaw.mock.calls.length).toBe(5);
	});

	it("findByUrl: page_key로 찾고 없으면 null", async () => {
		const { store, queryRaw } = createStore();

		await expect(
			store.findByUrl(USER_ID, "https://a.com/p?utm_source=x#top"),
		).resolves.toBeNull();
		expect(lastCall(queryRaw).values).toEqual([USER_ID, "https://a.com/p"]);
	});

	it("주소 형식이 아니면 쿼리 전에 InvalidInputError", async () => {
		const { store, queryRaw, executeRaw } = createStore();

		await expect(store.findByUrl(USER_ID, "nope")).rejects.toBeInstanceOf(
			InvalidInputError,
		);
		await expect(store.removeByUrl(USER_ID, "nope")).rejects.toBeInstanceOf(
			InvalidInputError,
		);
		await expect(
			store.add(USER_ID, { url: "nope", title: "t" }),
		).rejects.toBeInstanceOf(InvalidInputError);
		await expect(
			store.addMany(USER_ID, [{ url: "nope", title: "t" }]),
		).rejects.toBeInstanceOf(InvalidInputError);
		await expect(
			store.update(USER_ID, 1, { url: "nope", title: "t", previousUrl: "x" }),
		).rejects.toBeInstanceOf(InvalidInputError);
		expect(queryRaw).not.toHaveBeenCalled();
		expect(executeRaw).not.toHaveBeenCalled();
	});

	it("add: 제목을 trim하고 파비콘은 비우며 소유자·page_key는 서버가 정한다", async () => {
		const { store, queryRaw } = createStore([{ row: { id: 1 } }]);

		await expect(
			store.add(USER_ID, {
				url: "https://a.com/p?utm_source=x",
				title: "  제목  ",
				user_id: OTHER_ID,
				page_key: "hack",
			} as never),
		).resolves.toEqual({ id: 1 });
		expect(JSON.parse(lastCall(queryRaw).values[0] as string)).toEqual({
			url: "https://a.com/p?utm_source=x",
			title: "제목",
			favIconUrl: null,
			user_id: USER_ID,
			page_key: "https://a.com/p",
		});
	});

	it("addMany: 이미 있는 페이지는 건너뛰는(do nothing) 한 문장이고 빈 목록은 쿼리하지 않는다", async () => {
		const { store, executeRaw } = createStore();

		await store.addMany(USER_ID, []);
		expect(executeRaw).not.toHaveBeenCalled();

		await store.addMany(USER_ID, [
			{ url: "https://a.com/p", title: "A", createdAt: "2026-01-01T00:00:00Z" },
			{ url: "https://b.com/", title: "B", favIconUrl: "https://b.com/i.png" },
		]);

		const sql = lastCall(executeRaw);

		expect(normalize(sql.text)).toContain(
			"on conflict (user_id, page_key) do nothing",
		);
		expect(JSON.parse(sql.values[0] as string)).toEqual([
			{
				url: "https://a.com/p",
				title: "A",
				favIconUrl: null,
				user_id: USER_ID,
				page_key: "https://a.com/p",
				created_at: "2026-01-01T00:00:00Z",
			},
			{
				url: "https://b.com/",
				title: "B",
				favIconUrl: "https://b.com/i.png",
				user_id: USER_ID,
				page_key: "https://b.com/",
				created_at: null,
			},
		]);
	});

	it("update: 호스트가 같으면 파비콘을 건드리지 않고 달라지면 비운다. 행이 없으면 null", async () => {
		const { store, queryRaw } = createStore();

		await expect(
			store.update(USER_ID, 4, {
				url: "https://a.com/q",
				title: " T ",
				previousUrl: "https://a.com/p",
			}),
		).resolves.toBeNull();
		expect(normalize(lastCall(queryRaw).text)).not.toContain("favIconUrl");
		expect(JSON.parse(lastCall(queryRaw).values[0] as string)).toEqual({
			url: "https://a.com/q",
			title: "T",
			page_key: "https://a.com/q",
		});
		expect(lastCall(queryRaw).values.slice(1)).toEqual(["4", USER_ID]);

		await store.update(USER_ID, 4, {
			url: "https://other.com/q",
			title: "T",
			previousUrl: "https://a.com/p",
		});
		expect(normalize(lastCall(queryRaw).text)).toContain(
			'"favIconUrl" = r."favIconUrl"',
		);
		expect(
			JSON.parse(lastCall(queryRaw).values[0] as string).favIconUrl,
		).toBeNull();
	});
});
