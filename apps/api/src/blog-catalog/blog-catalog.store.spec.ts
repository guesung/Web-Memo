import type { PrismaService } from "../prisma/prisma.service.js";
import { BlogCatalogStore } from "./blog-catalog.store.js";
import type { IngestRequest } from "./validate.js";

const LEASE_TOKEN = "3f2b1c9e-8a4d-4c1e-9b7a-0d5e6f7a8b9c";

const createStore = (
	rows: { result: unknown }[] = [{ result: { ok: true } }],
) => {
	const prisma = { $queryRaw: vi.fn(async () => rows) };

	return {
		prisma,
		store: new BlogCatalogStore(prisma as unknown as PrismaService),
	};
};

/** $queryRaw 태그드 템플릿 호출에서 SQL 문장과 바인딩 값을 꺼낸다 */
const lastCall = (prisma: { $queryRaw: ReturnType<typeof vi.fn> }) => {
	const [strings, ...values] = prisma.$queryRaw.mock.calls[0] as [
		string[],
		...unknown[],
	];

	return { sql: strings.join("?").replace(/\s+/g, " "), values };
};

describe("BlogCatalogStore", () => {
	it("claim은 claim_blog_sync를 같은 인자 순서로 부른다", async () => {
		const { store, prisma } = createStore();
		const request: IngestRequest = {
			action: "claim",
			blogId: "toss",
			trigger: "daily",
			force: false,
			leaseSeconds: 1200,
		};

		await expect(store.run(request)).resolves.toEqual({ ok: true });

		const { sql, values } = lastCall(prisma);

		expect(sql).toContain("memo.claim_blog_sync(");
		expect(values).toEqual(["toss", "daily", false, 1200]);
	});

	it("batch는 글 목록을 JSON 문자열로 넘긴다", async () => {
		const { store, prisma } = createStore();
		const items = [
			{
				providerId: "1",
				title: "글",
				url: "https://toss.tech/article/a",
				publishedAt: null,
				updatedAt: null,
				aliasUrls: [],
			},
		];

		await store.run({
			action: "batch",
			blogId: "toss",
			generation: 3,
			leaseToken: LEASE_TOKEN,
			items,
		});

		const { sql, values } = lastCall(prisma);

		expect(sql).toContain("memo.ingest_blog_batch(");
		expect(values).toEqual(["toss", 3, LEASE_TOKEN, JSON.stringify(items)]);
	});

	it("checkpoint·finish는 각자의 DB 함수를 부른다", async () => {
		const { store, prisma } = createStore();

		await store.run({
			action: "checkpoint",
			blogId: "daangn",
			generation: 1,
			leaseToken: LEASE_TOKEN,
			checkpoint: { cursor: "a" },
		});
		await store.run({
			action: "finish",
			blogId: "geeknews",
			generation: 1,
			leaseToken: LEASE_TOKEN,
			evidence: { kind: "geeknews", entryCount: 2, uniqueCount: 2 },
		});

		const sqls = prisma.$queryRaw.mock.calls.map((call) =>
			(call as unknown as [string[]])[0].join("?"),
		);

		expect(sqls[0]).toContain("memo.save_blog_checkpoint(");
		expect(sqls[1]).toContain("memo.finish_blog_sync(");
	});

	it("fail은 체크포인트가 없으면 null을 넘긴다", async () => {
		const { store, prisma } = createStore();

		await store.run({
			action: "fail",
			blogId: "toss",
			generation: 2,
			leaseToken: LEASE_TOKEN,
			errorCode: "network",
			checkpoint: null,
			keepCheckpoint: true,
		});

		const { sql, values } = lastCall(prisma);

		expect(sql).toContain("memo.fail_blog_sync(");
		expect(values).toEqual(["toss", 2, LEASE_TOKEN, "network", null, true]);
	});

	it("결과 행이 없으면 빈 객체를 돌려준다(원본의 data ?? {})", async () => {
		const { store } = createStore([]);

		await expect(
			store.run({
				action: "claim",
				blogId: "toss",
				trigger: "daily",
				force: false,
				leaseSeconds: 1200,
			}),
		).resolves.toEqual({});
	});
});
