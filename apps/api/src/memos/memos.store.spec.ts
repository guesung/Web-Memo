import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { parseMemoListQuery } from "./memo-list-query.js";
import { buildMemoSource, MemosStore } from "./memos.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";

const toQuery = (raw: Record<string, unknown>) => {
	const parsed = parseMemoListQuery(raw);

	if (!parsed.ok) {
		throw new Error(parsed.message);
	}

	return parsed.query;
};

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

describe("buildMemoSource", () => {
	it("항상 현재 사용자·삭제 안 됨으로 시작하고 사용자 id는 바인딩 파라미터다", () => {
		const { text: sql, values } = buildMemoSource(USER_ID, toQuery({}));

		expect(normalize(sql)).toBe(
			"from memo.memo m left join memo.category c on c.id = m.category_id where m.user_id = $1::uuid and m.deleted_at is null",
		);
		expect(values).toEqual([USER_ID]);
	});

	it("카테고리로 거르면 inner join + 이름 비교", () => {
		const { text: sql, values } = buildMemoSource(
			USER_ID,
			toQuery({ category: "work" }),
		);

		expect(normalize(sql)).toContain(
			"join memo.category c on c.id = m.category_id where",
		);
		expect(normalize(sql)).not.toContain("left join");
		expect(normalize(sql)).toContain("c.name = $2");
		expect(values).toEqual([USER_ID, "work"]);
	});

	it("검색어는 네 컬럼 ilike(바인딩)이고 SQL 문자열에 값이 들어가지 않는다", () => {
		const { text: sql, values } = buildMemoSource(
			USER_ID,
			toQuery({ searchQuery: "a'; drop table x;--" }),
		);

		expect(normalize(sql)).toContain(
			'(m.title ilike $2 or m.memo ilike $3 or m.impression ilike $4 or m."actionItem" ilike $5)',
		);
		expect(sql).not.toContain("drop table");
		expect(values.slice(1)).toEqual(Array(4).fill("%a'; drop table x;--%"));
	});

	it("도메인은 원본과 같은 정규식(imatch -> ~*)을 파라미터로 쓴다", () => {
		const { text: sql, values } = buildMemoSource(
			USER_ID,
			toQuery({ domain: "www.example.com" }),
		);

		expect(normalize(sql)).toContain("m.url ~* $2");
		expect(values[1]).toBe("^https?://(www\\.)?example\\.com([/:?#]|$)");
	});

	it("불리언 필터는 = 비교다(NULL은 false 필터에 걸리지 않는다)", () => {
		const { text: sql, values } = buildMemoSource(
			USER_ID,
			toQuery({ isWish: "false", isStar: "true", isReading: "false" }),
		);

		expect(normalize(sql)).toContain(
			'm."isWish" = $2 and m."isStar" = $3 and m."isReading" = $4',
		);
		expect(values).toEqual([USER_ID, false, true, false]);
	});

	it("날짜 정렬의 복합 커서: 같은 시각은 id로 잇고 null 행이 이어진다", () => {
		const { text: sql, values } = buildMemoSource(
			USER_ID,
			toQuery({
				cursorValue: "2026-11-22T10:00:00.123456+00:00",
				cursorId: "42",
			}),
		);

		expect(normalize(sql)).toContain(
			"(m.updated_at < $2::timestamptz or (m.updated_at = $3::timestamptz and m.id < $4::bigint) or m.updated_at is null)",
		);
		expect(values).toEqual([
			USER_ID,
			"2026-11-22T10:00:00.123456+00:00",
			"2026-11-22T10:00:00.123456+00:00",
			"42",
		]);
	});

	it("제목 정렬의 복합 커서는 오름차순(>)이고 null 행을 잇지 않는다", () => {
		const { text: sql } = buildMemoSource(
			USER_ID,
			toQuery({ sortBy: "title", cursorValue: "Beta", cursorId: "7" }),
		);

		expect(normalize(sql)).toContain(
			"(m.title > $2::text or (m.title = $3::text and m.id > $4::bigint))",
		);
	});

	it("값이 null인 커서는 null 구간에서 id 내림차순으로 잇는다", () => {
		const { text: sql, values } = buildMemoSource(
			USER_ID,
			toQuery({ cursorId: "9" }),
		);

		expect(normalize(sql)).toContain(
			"(m.updated_at is null and m.id < $2::bigint)",
		);
		expect(values).toEqual([USER_ID, "9"]);
	});

	it("문자열 커서: 날짜는 <, 제목은 >", () => {
		const date = buildMemoSource(
			USER_ID,
			toQuery({ cursor: "2026-11-22T10:00:00Z" }),
		);
		const title = buildMemoSource(
			USER_ID,
			toQuery({ sortBy: "title", cursor: "Beta" }),
		);

		expect(normalize(date.text)).toContain("m.updated_at < $2::timestamptz");
		expect(normalize(title.text)).toContain("m.title > $2::text");
	});
});

describe("MemosStore.list", () => {
	const createStore = (rows: unknown[] = [], count = 0) => {
		const queryRaw = vi.fn(async (sql: Sql) =>
			normalize(sql.text).startsWith("select count(*)") ? [{ count }] : rows,
		);

		return {
			store: new MemosStore({
				$queryRaw: queryRaw,
			} as unknown as PrismaService),
			queryRaw,
		};
	};

	it("withCount면 목록 쿼리와 개수 쿼리 두 번, 둘 다 같은 사용자 조건", async () => {
		const memo = { id: 1, category: null };
		const { store, queryRaw } = createStore([{ row: memo }], 7);

		await expect(store.list(USER_ID, toQuery({ limit: "5" }))).resolves.toEqual(
			{
				data: [memo],
				count: 7,
			},
		);

		expect(queryRaw).toHaveBeenCalledTimes(2);
		for (const [sql] of queryRaw.mock.calls) {
			expect(sql.values[0]).toBe(USER_ID);
			expect(normalize(sql.text)).toContain("m.user_id = $1::uuid");
		}
	});

	it("withCount=false면 개수 쿼리를 건너뛰고 count는 null", async () => {
		const { store, queryRaw } = createStore();

		await expect(
			store.list(USER_ID, toQuery({ withCount: "false" })),
		).resolves.toEqual({
			data: [],
			count: null,
		});
		expect(queryRaw).toHaveBeenCalledTimes(1);
	});

	it("날짜 정렬은 desc nulls last + id desc, 제목 정렬은 asc + id asc, limit은 바인딩", async () => {
		const { store, queryRaw } = createStore();

		await store.list(USER_ID, toQuery({ withCount: "false", limit: "30" }));
		await store.list(USER_ID, toQuery({ withCount: "false", sortBy: "title" }));

		const [byDate, byTitle] = queryRaw.mock.calls.map(([sql]) =>
			normalize(sql.text),
		);

		expect(byDate).toContain(
			"order by m.updated_at desc nulls last, m.id desc limit $2",
		);
		expect(byTitle).toContain("order by m.title asc, m.id asc limit $2");
		expect(queryRaw.mock.calls[0]?.[0].values).toEqual([USER_ID, 30]);
	});
});
