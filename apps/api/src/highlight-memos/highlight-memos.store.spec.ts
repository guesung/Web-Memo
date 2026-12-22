import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { HighlightMemosStore } from "./highlight-memos.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

const createStore = (rows: unknown[] = []) => {
	const queryRaw = vi.fn(async (_sql: Sql) => rows);

	return {
		store: new HighlightMemosStore({
			$queryRaw: queryRaw,
		} as unknown as PrismaService),
		queryRaw,
	};
};

const lastSql = (queryRaw: ReturnType<typeof createStore>["queryRaw"]) =>
	queryRaw.mock.calls.at(-1)?.[0] as Sql;

describe("HighlightMemosStore", () => {
	it("create: 사용자를 인자로 받는 DB 함수를 부르고 결과를 그대로 돌려준다(NUL은 지운다)", async () => {
		const result = {
			memo_id: 5,
			highlight_id: 2,
			created: true,
			deleted_at: null,
		};
		const { store, queryRaw } = createStore([{ result }]);

		await expect(store.create(USER_ID, 2, "a\u0000b")).resolves.toEqual(result);
		expect(normalize(lastSql(queryRaw).text)).toContain(
			"memo.create_memo_from_highlight_for_user( $1::uuid, $2::bigint, $3 )",
		);
		expect(lastSql(queryRaw).values).toEqual([USER_ID, "2", "ab"]);
	});

	it("연결 조회: 사용자로 좁히고 id는 중복 없이 바인딩한다. 빈 목록은 쿼리하지 않는다", async () => {
		const { store, queryRaw } = createStore([{ row: { memo_id: 1 } }]);

		await expect(store.findByHighlightIds(USER_ID, [])).resolves.toEqual([]);
		expect(queryRaw).not.toHaveBeenCalled();

		await expect(store.findByHighlightIds(USER_ID, [3, 3, 4])).resolves.toEqual(
			[{ memo_id: 1 }],
		);
		expect(normalize(lastSql(queryRaw).text)).toContain(
			"s.user_id = $1::uuid and s.highlight_id = any($2::bigint[])",
		);
		expect(normalize(lastSql(queryRaw).text)).toContain(
			"on m.id = s.memo_id and m.user_id = s.user_id",
		);
		expect(lastSql(queryRaw).values).toEqual([USER_ID, ["3", "4"]]);

		await store.findByMemoIds(USER_ID, [9]);
		expect(normalize(lastSql(queryRaw).text)).toContain(
			"s.user_id = $1::uuid and s.memo_id = any($2::bigint[])",
		);
	});
});
