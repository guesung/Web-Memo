import {
	BlogCatalogService,
	IngestRejectedError,
} from "./blog-catalog.service.js";
import type { BlogCatalogStore } from "./blog-catalog.store.js";
import type { IngestRequest } from "./validate.js";

const REQUEST: IngestRequest = {
	action: "checkpoint",
	blogId: "toss",
	generation: 1,
	leaseToken: "3f2b1c9e-8a4d-4c1e-9b7a-0d5e6f7a8b9c",
	checkpoint: { nextPage: 2 },
};

const prismaError = (code: string, message: string) => ({
	code: "P2010",
	meta: {
		driverAdapterError: { cause: { kind: "postgres", code, message } },
	},
});

const createService = () => {
	const store = { run: vi.fn() };

	return {
		store,
		service: new BlogCatalogService(store as unknown as BlogCatalogStore),
	};
};

describe("BlogCatalogService", () => {
	it("DB 결과를 그대로 돌려준다", async () => {
		const { service, store } = createService();

		store.run.mockResolvedValue({ claimed: false, reason: "lease_active" });

		await expect(service.ingest(REQUEST)).resolves.toEqual({
			claimed: false,
			reason: "lease_active",
		});
	});

	it("stale lease(PT409)는 409로 번역한다", async () => {
		const { service, store } = createService();

		store.run.mockRejectedValue(prismaError("PT409", "stale_lease"));

		await expect(service.ingest(REQUEST)).rejects.toMatchObject({
			status: 409,
			code: "stale_lease",
			message: "stale_lease",
		});
	});

	it("DB 검증 거절(22xxx)은 422로 번역하고 사유를 담는다", async () => {
		const { service, store } = createService();

		store.run.mockRejectedValue(prismaError("22023", "count_mismatch"));

		const error = await service.ingest(REQUEST).catch((reason) => reason);

		expect(error).toBeInstanceOf(IngestRejectedError);
		expect(error).toMatchObject({
			status: 422,
			code: "rejected",
			message: "count_mismatch",
		});
	});

	it("알 수 없는 오류는 번역하지 않고 그대로 던진다", async () => {
		const { service, store } = createService();
		const failure = prismaError("XX000", "relation memo.secret_table exploded");

		store.run.mockRejectedValue(failure);

		await expect(service.ingest(REQUEST)).rejects.toBe(failure);
	});

	it("연결 실패 같은 Postgres 밖의 오류도 그대로 던진다", async () => {
		const { service, store } = createService();
		const failure = new Error("connection refused");

		store.run.mockRejectedValue(failure);

		await expect(service.ingest(REQUEST)).rejects.toBe(failure);
	});
});
