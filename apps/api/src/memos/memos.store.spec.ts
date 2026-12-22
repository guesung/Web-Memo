import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { parseMemoListQuery } from "./memo-list-query.js";
import { InvalidMemoError } from "./memo-write-payload.js";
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

describe("MemosStore 읽기·쓰기·휴지통", () => {
	const OTHER_ID = "99999999-8888-4777-8666-555555555555";
	const createStore = (rows: unknown[] = []) => {
		const queryRaw = vi.fn(async (_sql: Sql) => rows);

		return {
			store: new MemosStore({
				$queryRaw: queryRaw,
			} as unknown as PrismaService),
			queryRaw,
		};
	};
	const lastSql = (queryRaw: ReturnType<typeof createStore>["queryRaw"]) =>
		queryRaw.mock.calls.at(-1)?.[0] as Sql;

	describe("읽기", () => {
		it("모든 읽기 쿼리는 현재 사용자로 시작하고 사용자 id는 첫 번째 바인딩 값이다", async () => {
			const { store, queryRaw } = createStore();

			await store.countMine(USER_ID);
			await store.findByUrl(USER_ID, "https://a.com/p");
			await store.findBySamePath(USER_ID, "https://a.com/p?x=1");
			await store.findById(USER_ID, 3);
			await store.findAll(USER_ID);
			await store.listDomains(USER_ID, {});
			await store.listCandidates(USER_ID, { offset: 0, limit: 5 });
			await store.listTrash(USER_ID);

			expect(queryRaw).toHaveBeenCalledTimes(8);
			for (const [sql] of queryRaw.mock.calls) {
				expect(normalize(sql.text)).toContain("m.user_id = $1::uuid");
				expect(sql.values[0]).toBe(USER_ID);
				expect(sql.values).not.toContain(OTHER_ID);
			}
		});

		it("by-url: page_key·옛 빈 키·URL 접두로 좁히고 읽은 뒤 다시 비교해 최근 수정 순으로 낸다", async () => {
			const row = (
				id: number,
				pageKey: string,
				url: string,
				updatedAt: string | null,
			) => ({
				row: {
					id,
					page_key: pageKey,
					url,
					updated_at: updatedAt,
					category: null,
				},
			});
			const { store, queryRaw } = createStore([
				row(
					1,
					"https://a.com/p",
					"https://a.com/p",
					"2026-01-01T00:00:00+00:00",
				),
				row(2, "", "https://a.com/p?utm_source=x", "2026-03-01T00:00:00+00:00"),
				row(3, "", "https://a.com/p?id=2", "2026-04-01T00:00:00+00:00"),
				row(4, "https://a.com/p", "https://a.com/p", null),
			]);

			const memos = await store.findByUrl(USER_ID, "https://a.com/p#top");

			// 3번은 옛 행의 URL을 계산한 키(`?id=2`)가 달라 걸러진다. null은 뒤, 같은 시각이면 id 큰 순
			expect(memos.map((memo) => memo.id)).toEqual([2, 1, 4]);
			const sql = lastSql(queryRaw);

			expect(normalize(sql.text)).toContain(
				"m.page_key in ($2, '') and m.url like $3",
			);
			expect(sql.values).toEqual([
				USER_ID,
				"https://a.com/p",
				"https://a.com/p%",
			]);
		});

		it("same-path: 경로 접두 패턴은 LIKE 와일드카드를 이스케이프한다", async () => {
			const { store, queryRaw } = createStore();

			await store.findBySamePath(USER_ID, "https://a.com/50%_off?x=1");

			expect(lastSql(queryRaw).values).toEqual([
				USER_ID,
				"https://a.com/50\\%\\_off%",
				"https://a.com/50\\%\\_off%",
			]);
		});

		it("domains: 중복 없이 이름순이고 http(s)가 아닌 주소는 뺀다", async () => {
			const { store } = createStore([
				{ url: "https://www.zeta.com/a" },
				{ url: "https://alpha.io/b" },
				{ url: "https://zeta.com/c" },
				{ url: "chrome://settings" },
			]);

			await expect(store.listDomains(USER_ID, {})).resolves.toEqual([
				"alpha.io",
				"zeta.com",
			]);
		});

		it("candidates: urlPattern은 ilike 바인딩, 없으면 조건을 더하지 않는다", async () => {
			const { store, queryRaw } = createStore();

			await store.listCandidates(USER_ID, {
				offset: 10,
				limit: 50,
				urlPattern: "%a.com%",
			});
			expect(normalize(lastSql(queryRaw).text)).toContain("and m.url ilike $2");
			expect(lastSql(queryRaw).values).toEqual([USER_ID, "%a.com%", 10, 50]);

			await store.listCandidates(USER_ID, { offset: 0, limit: 5 });
			expect(normalize(lastSql(queryRaw).text)).not.toContain("ilike");
		});

		it("공개 메모 수는 60초 동안 한 번만 센다", async () => {
			const { store, queryRaw } = createStore([{ count: 1234 }]);

			await expect(store.countAll(1_000)).resolves.toBe(1234);
			await expect(store.countAll(30_000)).resolves.toBe(1234);
			expect(queryRaw).toHaveBeenCalledTimes(1);

			await store.countAll(62_000);
			expect(queryRaw).toHaveBeenCalledTimes(2);
		});
	});

	describe("쓰기", () => {
		it("insert: 본문의 user_id·page_key는 무시하고 토큰의 사용자와 서버가 계산한 page_key를 넣는다", async () => {
			const { store, queryRaw } = createStore([{ row: { id: 1 } }]);
			const dto = {
				title: "t",
				url: "https://a.com/p?utm_source=x#h",
				memo: "m",
				user_id: OTHER_ID,
				page_key: "hack",
				is_public: true,
			};

			await expect(store.insert(USER_ID, dto as never)).resolves.toEqual([
				{ id: 1 },
			]);

			const sql = lastSql(queryRaw);
			const payload = JSON.parse(sql.values[0] as string);

			expect(payload).toEqual({
				title: "t",
				url: "https://a.com/p?utm_source=x#h",
				memo: "m",
				user_id: USER_ID,
				page_key: "https://a.com/p",
			});
			expect(sql.text).not.toContain("is_public");
			expect(JSON.stringify(sql.values)).not.toContain(OTHER_ID);
		});

		it("insert: 주소 형식이 아니면 DB에 가지 않고 InvalidMemoError", async () => {
			const { store, queryRaw } = createStore();

			await expect(
				store.insert(USER_ID, { title: "t", url: "nope", memo: "" } as never),
			).rejects.toBeInstanceOf(InvalidMemoError);
			expect(queryRaw).not.toHaveBeenCalled();
		});

		it("update: where에 id와 user_id가 함께 들어가고, 소유자·id는 바꿀 수 없다", async () => {
			const { store, queryRaw } = createStore();

			await store.update(USER_ID, 7, {
				title: "new",
				isStar: true,
				user_id: OTHER_ID,
				id: 1,
			} as never);

			const sql = lastSql(queryRaw);

			expect(normalize(sql.text)).toContain(
				'set "title" = r."title", "isStar" = r."isStar"',
			);
			expect(normalize(sql.text)).toContain(
				"where t.id = $2::bigint and t.user_id = $3::uuid",
			);
			expect(sql.values).toEqual([
				JSON.stringify({ title: "new", isStar: true }),
				"7",
				USER_ID,
			]);
		});

		it("update: 바꿀 필드가 없으면 InvalidMemoError", async () => {
			const { store, queryRaw } = createStore();

			await expect(
				store.update(USER_ID, 7, {} as never),
			).rejects.toBeInstanceOf(InvalidMemoError);
			expect(queryRaw).not.toHaveBeenCalled();
		});

		it("upsert: 모든 행의 user_id를 현재 사용자로 덮고, 충돌 갱신은 내 행일 때만 한다", async () => {
			const { store, queryRaw } = createStore();

			await store.upsert(USER_ID, [
				{
					id: 1,
					title: "a",
					url: "https://a.com",
					memo: "",
					user_id: OTHER_ID,
					category: { id: 5 },
				},
				{ id: 2, title: "b", url: "https://b.com", memo: "", category_id: 6 },
			] as never);

			const sql = lastSql(queryRaw);
			const payloads = JSON.parse(sql.values[0] as string);

			expect(
				payloads.map((payload: { user_id: string }) => payload.user_id),
			).toEqual([USER_ID, USER_ID]);
			expect(
				payloads.map((payload: { category_id: number }) => payload.category_id),
			).toEqual([5, 6]);
			expect(normalize(sql.text)).toContain("on conflict (id) do update set");
			expect(normalize(sql.text)).toContain("where t.user_id = $2::uuid");
			expect(normalize(sql.text)).not.toContain('"user_id" = excluded');
			expect(normalize(sql.text)).not.toContain('"id" = excluded');
			expect(sql.values[1]).toBe(USER_ID);
		});

		it("upsert: 빈 배열은 DB에 가지 않고, 같은 id 중복·id 섞임은 거절한다", async () => {
			const { store, queryRaw } = createStore();

			await expect(store.upsert(USER_ID, [])).resolves.toEqual([]);
			await expect(
				store.upsert(USER_ID, [{ id: 1 }, { id: 1 }] as never),
			).rejects.toBeInstanceOf(InvalidMemoError);
			await expect(
				store.upsert(USER_ID, [{ id: 1 }, { title: "x" }] as never),
			).rejects.toBeInstanceOf(InvalidMemoError);
			expect(queryRaw).not.toHaveBeenCalled();
		});
	});

	describe("휴지통", () => {
		it("softDelete·restore: user_id와 id 목록으로 걸러 한 문장으로 바꾼다", async () => {
			const { store, queryRaw } = createStore();

			await store.softDelete(USER_ID, [1, 2]);
			expect(normalize(lastSql(queryRaw).text)).toContain(
				"set deleted_at = now() where t.user_id = $1::uuid and t.id in ($2::bigint, $3::bigint)",
			);
			expect(lastSql(queryRaw).values).toEqual([USER_ID, "1", "2"]);

			await store.restore(USER_ID, [3]);
			expect(normalize(lastSql(queryRaw).text)).toContain(
				"set deleted_at = null where t.user_id = $1::uuid",
			);
		});

		it("deletePermanently: 휴지통(deleted_at이 있는 행)만 지운다", async () => {
			const { store, queryRaw } = createStore();

			await store.deletePermanently(USER_ID, [4]);

			expect(normalize(lastSql(queryRaw).text)).toContain(
				"delete from memo.memo as t where t.user_id = $1::uuid and t.deleted_at is not null and t.id in ($2::bigint)",
			);
		});

		it("id가 비어 있으면 DB에 가지 않는다", async () => {
			const { store, queryRaw } = createStore();

			await expect(store.softDelete(USER_ID, [])).resolves.toEqual([]);
			await expect(store.restore(USER_ID, [])).resolves.toEqual([]);
			await expect(store.deletePermanently(USER_ID, [])).resolves.toEqual([]);
			expect(queryRaw).not.toHaveBeenCalled();
		});

		it("trash 조회는 삭제된 행만, 최근에 버린 순으로 읽는다", async () => {
			const { store, queryRaw } = createStore();

			await store.listTrash(USER_ID);

			expect(normalize(lastSql(queryRaw).text)).toContain(
				"m.deleted_at is not null order by m.deleted_at desc limit $2",
			);
		});
	});
});
