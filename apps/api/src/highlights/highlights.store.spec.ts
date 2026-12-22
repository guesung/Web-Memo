import { InvalidInputError } from "../common/db-errors.js";
import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { parseHighlightListQuery } from "./highlight-list-query.js";
import { HighlightsStore } from "./highlights.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";
const OTHER_ID = "99999999-8888-4777-8666-555555555555";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

const createStore = (...results: unknown[][]) => {
	const queryRaw = vi.fn(async (_sql: Sql) => results.shift() ?? []);

	return {
		store: new HighlightsStore({
			$queryRaw: queryRaw,
		} as unknown as PrismaService),
		queryRaw,
	};
};

const lastSql = (queryRaw: ReturnType<typeof createStore>["queryRaw"]) =>
	queryRaw.mock.calls.at(-1)?.[0] as Sql;

const toQuery = (raw: Record<string, unknown>) => {
	const parsed = parseHighlightListQuery(raw);

	if (!parsed.ok) {
		throw new Error(parsed.message);
	}

	return parsed.value;
};

const row = (id: number, url: string, pageKey: string) => ({
	row: { id, url, page_key: pageKey },
});

describe("HighlightsStore", () => {
	it("모든 쿼리는 현재 사용자로 좁힌다(소유자 확인은 서버 코드가 유일하다)", async () => {
		const { store, queryRaw } = createStore();

		await store.findByUrl(USER_ID, "https://a.com/p");
		await store.findByUrls(USER_ID, ["https://a.com/p"]);
		await store.findById(USER_ID, 3);
		await store.list(USER_ID, toQuery({}));
		await store.insert(USER_ID, { url: "https://a.com/p", exact_text: "x" });
		await store.update(USER_ID, 3, { note: "n" });
		await store.remove(USER_ID, 3);
		await store.countByUrls(USER_ID, ["https://a.com/p"]);
		await store.countByPageKeys(USER_ID, ["https://a.com/p"]);

		// countByPageKeys는 쿼리를 둘 낸다
		expect(queryRaw).toHaveBeenCalledTimes(10);
		for (const [sql] of queryRaw.mock.calls) {
			// 조회·수정·삭제는 where의 바인딩 값으로, 저장(insert)은 행 JSON의 user_id로 소유자가 들어간다
			expect(JSON.stringify(sql.values)).toContain(USER_ID);
			expect(JSON.stringify(sql.values)).not.toContain(OTHER_ID);
		}
	});

	it("findByUrl: page_key·옛 빈 키·URL 접두로 좁히고 읽은 뒤 키를 다시 비교한다", async () => {
		const { store, queryRaw } = createStore([
			row(1, "https://a.com/p", "https://a.com/p"),
			row(2, "https://a.com/p?utm_source=x", ""),
			row(3, "https://a.com/p?id=2", ""),
			row(4, "https://a.com/p", "https://a.com/other"),
		]);

		const rows = await store.findByUrl(USER_ID, "https://a.com/p#top");

		// 3번은 옛 행의 URL에서 계산한 키(`?id=2`)가 달라 걸러진다
		expect(rows.map((highlight) => highlight.id)).toEqual([1, 2]);
		expect(normalize(lastSql(queryRaw).text)).toContain(
			"h.page_key in ($2, '') and h.url like $3",
		);
		expect(lastSql(queryRaw).values).toEqual([
			USER_ID,
			"https://a.com/p",
			"https://a.com/p%",
		]);
	});

	it("findByUrls: 주소를 page_key로 바꿔 중복을 없애고, 빈 목록은 쿼리하지 않는다", async () => {
		const { store, queryRaw } = createStore([
			row(1, "https://a.com/p", "https://a.com/p"),
			row(2, "https://b.com/", ""),
			row(3, "https://c.com/", "https://c.com/"),
			row(4, "garbage", ""),
		]);

		await expect(store.findByUrls(USER_ID, [])).resolves.toEqual([]);
		await expect(store.findByUrls(USER_ID, ["", ""])).resolves.toEqual([]);
		expect(queryRaw).not.toHaveBeenCalled();

		const rows = await store.findByUrls(USER_ID, [
			"https://a.com/p",
			"https://a.com/p?utm_source=x",
			"https://b.com/#frag",
		]);

		expect(rows.map((highlight) => highlight.id)).toEqual([1, 2]);
		expect(lastSql(queryRaw).values).toEqual([
			USER_ID,
			["https://a.com/p", "https://b.com/"],
		]);
	});

	it("findByUrls: 주소 형식이 아닌 항목이 있으면 InvalidInputError", async () => {
		const { store, queryRaw } = createStore();

		await expect(
			store.findByUrls(USER_ID, ["https://a.com/p", "nope"]),
		).rejects.toBeInstanceOf(InvalidInputError);
		expect(queryRaw).not.toHaveBeenCalled();
	});

	it("findById: 없으면 null", async () => {
		const { store } = createStore([], [{ row: { id: 3 } }]);

		await expect(store.findById(USER_ID, 3)).resolves.toBeNull();
		await expect(store.findById(USER_ID, 3)).resolves.toEqual({ id: 3 });
	});

	it("list: 조건은 모두 바인딩이고 커서는 (생성 시각, id) 복합이다", async () => {
		const { store, queryRaw } = createStore();

		await store.list(
			USER_ID,
			toQuery({
				color: "blue",
				searchQuery: "a'; drop table x;--",
				cursorValue: "2026-12-22T12:00:00.5+00:00",
				cursorId: "9",
				limit: "7",
			}),
		);

		const sql = lastSql(queryRaw);

		expect(normalize(sql.text)).toContain(
			"h.user_id = $1::uuid and h.color = $2 and (h.exact_text ilike $3 or h.note ilike $4) and (h.created_at < $5::timestamptz or (h.created_at = $6::timestamptz and h.id < $7::bigint)) order by h.created_at desc, h.id desc limit $8",
		);
		expect(sql.text).not.toContain("drop table");
		expect(sql.values).toEqual([
			USER_ID,
			"blue",
			"%a'; drop table x;--%",
			"%a'; drop table x;--%",
			"2026-12-22T12:00:00.5+00:00",
			"2026-12-22T12:00:00.5+00:00",
			"9",
			7,
		]);
	});

	it("insert: 허용한 열만 담고 소유자·page_key는 서버가 정한다(요청 값은 무시)", async () => {
		const { store, queryRaw } = createStore();

		await store.insert(USER_ID, {
			url: "https://a.com/p?utm_source=x",
			exact_text: "a\u0000b",
			color: "blue",
			user_id: OTHER_ID,
			page_key: "hack",
			created_at: "2000-01-01",
		} as never);

		expect(JSON.parse(lastSql(queryRaw).values[0] as string)).toEqual({
			url: "https://a.com/p?utm_source=x",
			exact_text: "ab",
			color: "blue",
			user_id: USER_ID,
			page_key: "https://a.com/p",
		});
	});

	it("insert: 주소 형식이 아니면 쿼리 전에 InvalidInputError", async () => {
		const { store, queryRaw } = createStore();

		await expect(
			store.insert(USER_ID, { url: "nope", exact_text: "x" }),
		).rejects.toBeInstanceOf(InvalidInputError);
		expect(queryRaw).not.toHaveBeenCalled();
	});

	it("update: 색·메모만 바꾸고 수정 시각은 서버가 찍으며 scopeUrl이 있으면 조건에 더한다", async () => {
		const { store, queryRaw } = createStore();

		await store.update(USER_ID, 3, {
			note: null,
			color: "green",
			scopeUrl: "https://a.com/p",
			user_id: OTHER_ID,
			url: "https://hack.com",
		} as never);

		const sql = lastSql(queryRaw);

		expect(normalize(sql.text)).toContain(
			'set "color" = r."color", "note" = r."note", updated_at = now()',
		);
		expect(normalize(sql.text)).toContain(
			"where t.id = $2::bigint and t.user_id = $3::uuid and t.url = $4",
		);
		expect(sql.values).toEqual([
			JSON.stringify({ color: "green", note: null }),
			"3",
			USER_ID,
			"https://a.com/p",
		]);
	});

	it("update: 바꿀 필드가 없으면 InvalidInputError(scopeUrl만으로는 바꿀 것이 없다)", async () => {
		const { store, queryRaw } = createStore();

		await expect(store.update(USER_ID, 3, {})).rejects.toBeInstanceOf(
			InvalidInputError,
		);
		await expect(
			store.update(USER_ID, 3, { scopeUrl: "https://a.com" }),
		).rejects.toBeInstanceOf(InvalidInputError);
		expect(queryRaw).not.toHaveBeenCalled();
	});

	it("remove: scopeUrl이 없으면 id·사용자만, 있으면 주소도 맞아야 한다", async () => {
		const { store, queryRaw } = createStore();

		await store.remove(USER_ID, 3);
		expect(lastSql(queryRaw).values).toEqual(["3", USER_ID]);

		await store.remove(USER_ID, 3, "https://a.com/p");
		expect(normalize(lastSql(queryRaw).text)).toContain("and t.url = $3");
		expect(lastSql(queryRaw).values).toEqual(["3", USER_ID, "https://a.com/p"]);
	});

	it("countByUrls: 빈 목록은 쿼리하지 않고 집계는 사용자 조건과 함께 한다", async () => {
		const { store, queryRaw } = createStore([
			{ url: "https://a.com/p", count: 2 },
		]);

		await expect(store.countByUrls(USER_ID, [])).resolves.toEqual([]);
		expect(queryRaw).not.toHaveBeenCalled();
		await expect(
			store.countByUrls(USER_ID, ["https://a.com/p"]),
		).resolves.toEqual([{ url: "https://a.com/p", count: 2 }]);
		expect(normalize(lastSql(queryRaw).text)).toContain(
			"h.user_id = $1::uuid and h.url = any($2::text[]) group by h.url",
		);
	});

	it("countByPageKeys: 키가 채워진 행과 키가 빈 옛 행을 합치고 계산할 수 없는 옛 URL은 센 적 없다", async () => {
		const { store } = createStore(
			[{ page_key: "https://a.com/p", count: 2 }],
			[
				{ url: "https://a.com/p?utm_source=x" },
				{ url: "https://b.com/" },
				{ url: "https://other.com/" },
				{ url: "garbage" },
			],
		);

		await expect(
			store.countByPageKeys(USER_ID, [
				"https://a.com/p",
				"https://a.com/p",
				"https://b.com/",
				"",
			]),
		).resolves.toEqual([
			{ page_key: "https://a.com/p", count: 3 },
			{ page_key: "https://b.com/", count: 1 },
		]);
	});

	it("countByPageKeys: 빈 목록은 쿼리하지 않는다", async () => {
		const { store, queryRaw } = createStore();

		await expect(store.countByPageKeys(USER_ID, [""])).resolves.toEqual([]);
		expect(queryRaw).not.toHaveBeenCalled();
	});
});
