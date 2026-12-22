import { ForbiddenException } from "@nestjs/common";
import { InvalidInputError } from "../common/db-errors.js";
import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { BlogReadingStore } from "./blog-reading.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

const createStore = (result: unknown = { ok: true }) => {
	const queryRaw = vi.fn(async (_sql: Sql) => [{ result }]);

	return {
		store: new BlogReadingStore({
			$queryRaw: queryRaw,
		} as unknown as PrismaService),
		queryRaw,
	};
};

const dbError = (code: string, message: string) => ({
	meta: { driverAdapterError: { cause: { kind: "postgres", code, message } } },
});

describe("BlogReadingStore", () => {
	it("모든 호출은 사용자를 첫 인자로 넘기는 *_for_user 함수를 부른다", async () => {
		const { store, queryRaw } = createStore();

		await store.page(USER_ID, {});
		await store.summary(USER_ID);
		await store.setSubscription(USER_ID, "toss", true);
		await store.requestSync(USER_ID, "toss");

		const functions = queryRaw.mock.calls.map(
			([sql]) => /memo\.(\w+)\(/.exec(normalize(sql.text))?.[1],
		);

		expect(functions).toEqual([
			"get_blog_reading_page_for_user",
			"get_blog_reading_summary_for_user",
			"set_blog_subscription_for_user",
			"request_blog_sync_for_user",
		]);
		for (const [sql] of queryRaw.mock.calls) {
			expect(sql.values[0]).toBe(USER_ID);
		}
	});

	it("page: 빠진 인자는 원본 기본값(전체 구독·oldest·30개·첫 페이지)이다", async () => {
		const { store, queryRaw } = createStore();

		await store.page(USER_ID, {});

		expect(queryRaw.mock.calls[0][0].values).toEqual([
			USER_ID,
			null,
			"oldest",
			30,
			null,
			null,
		]);
	});

	it("page: 보낸 인자를 그대로 넘기고 커서는 JSON 문자열로 넘긴다", async () => {
		const { store, queryRaw } = createStore();
		const cursor = { blogId: "toss", providerId: "9", publishedAt: null };

		await store.page(USER_ID, {
			blogId: "toss",
			sort: "newest",
			pageSize: 50,
			cursor,
			catalogVersion: "2026-12-01T00:00:00.000Z",
		});

		expect(queryRaw.mock.calls[0][0].values).toEqual([
			USER_ID,
			"toss",
			"newest",
			50,
			JSON.stringify(cursor),
			"2026-12-01T00:00:00.000Z",
		]);
	});

	it("결과 jsonb를 그대로 돌려준다", async () => {
		const page = { items: [], nextCursor: null };
		const { store } = createStore(page);

		await expect(store.page(USER_ID, {})).resolves.toBe(page);
	});

	it("22023 + invalid_* 문구는 InvalidInputError(문구가 이유)", async () => {
		const queryRaw = vi
			.fn()
			.mockRejectedValue(dbError("22023", "invalid_cursor"));
		const store = new BlogReadingStore({
			$queryRaw: queryRaw,
		} as unknown as PrismaService);
		const error: unknown = await store
			.page(USER_ID, {})
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(InvalidInputError);
		expect((error as Error).message).toBe("invalid_cursor");
	});

	it("22023이어도 우리 문구가 아니면 그대로 던진다(내부 문구를 응답에 싣지 않는다)", async () => {
		const failure = dbError("22023", "cannot extract elements from a scalar");
		const store = new BlogReadingStore({
			$queryRaw: vi.fn().mockRejectedValue(failure),
		} as unknown as PrismaService);

		await expect(store.page(USER_ID, {})).rejects.toBe(failure);
	});

	it("42501은 subscription_required 문구일 때만 403, 권한 부족(permission denied)은 그대로 던진다", async () => {
		const denied = dbError("42501", "permission denied for function x");
		const store = new BlogReadingStore({
			$queryRaw: vi
				.fn()
				.mockRejectedValueOnce(dbError("42501", "subscription_required"))
				.mockRejectedValueOnce(denied),
		} as unknown as PrismaService);

		await expect(store.requestSync(USER_ID, "toss")).rejects.toBeInstanceOf(
			ForbiddenException,
		);
		await expect(store.requestSync(USER_ID, "toss")).rejects.toBe(denied);
	});
});
