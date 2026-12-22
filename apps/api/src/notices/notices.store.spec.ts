import type { Sql } from "../generated/prisma/internal/prismaNamespace.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { NoticesStore } from "./notices.store.js";

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

describe("NoticesStore", () => {
	it("노출 기간 안의 가장 최근 공지 하나를 DB 시각 기준으로 고른다", async () => {
		const queryRaw = vi.fn(async (_sql: Sql) => [{ row: { id: 3 } }]);
		const store = new NoticesStore({
			$queryRaw: queryRaw,
		} as unknown as PrismaService);

		await expect(store.findLatestActive()).resolves.toEqual({ id: 3 });

		const text = normalize((queryRaw.mock.calls[0][0] as Sql).text);

		expect(text).toContain("n.starts_at is null or n.starts_at <= now()");
		expect(text).toContain("n.ends_at is null or n.ends_at > now()");
		expect(text).toContain("order by n.created_at desc, n.id desc limit 1");
	});

	it("노출 중인 공지가 없으면 null", async () => {
		const store = new NoticesStore({
			$queryRaw: vi.fn(async () => []),
		} as unknown as PrismaService);

		await expect(store.findLatestActive()).resolves.toBeNull();
	});
});
