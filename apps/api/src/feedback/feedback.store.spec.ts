import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { FeedbackStore } from "./feedback.store.js";

const USER_ID = "11111111-2222-4333-8444-555555555555";

const createStore = () => {
	const executeRaw = vi.fn(async (_sql: Sql) => 1);

	return {
		store: new FeedbackStore({
			$executeRaw: executeRaw,
		} as unknown as PrismaService),
		executeRaw,
	};
};

describe("FeedbackStore", () => {
	it("작성자는 인자의 사용자이고 본문의 user_id 같은 값은 쿼리에 들어가지 않는다", async () => {
		const { store, executeRaw } = createStore();

		await store.insert(USER_ID, {
			content: "좋아요",
			email: "a@b.co",
			source_path: "/ko",
			user_id: "99999999-8888-4777-8666-555555555555",
		} as never);

		const sql = executeRaw.mock.calls[0][0] as Sql;

		expect(sql.values).toEqual(["좋아요", "a@b.co", "/ko", USER_ID]);
		expect(sql.text).toContain("insert into feedback.feedbacks");
	});

	it("익명이면 user_id는 null, 보내지 않은 선택 필드는 null이다", async () => {
		const { store, executeRaw } = createStore();

		await store.insert(null, { content: "익명" });

		expect((executeRaw.mock.calls[0][0] as Sql).values).toEqual([
			"익명",
			null,
			null,
			null,
		]);
	});

	it("문자열의 NUL을 지운다", async () => {
		const { store, executeRaw } = createStore();

		await store.insert(null, { content: "a\u0000b", email: "c\u0000d" });

		expect((executeRaw.mock.calls[0][0] as Sql).values.slice(0, 2)).toEqual([
			"ab",
			"cd",
		]);
	});
});
