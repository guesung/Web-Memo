import { describe, expect, it, vi } from "vitest";
import { MemoService } from "../memoService";

const createService = () => {
	const chain: Record<string, ReturnType<typeof vi.fn>> = {};
	for (const name of ["insert", "update", "upsert", "eq", "select"]) {
		chain[name] = vi.fn(() => chain);
	}
	const client = {
		schema: () => ({ from: () => chain }),
	} as never;
	return { service: new MemoService(client), chain };
};

describe("MemoService 저장 경로의 NUL 제거", () => {
	it("insertMemo는 문자열 필드의 NUL을 지우고 page_key를 정리된 URL로 계산한다", async () => {
		const { service, chain } = createService();
		await service.insertMemo({
			title: "M28\u0000 계약서.pdf",
			url: "file:///U:/docs/a.pdf\u0000",
			memo: "본문\u0000\u0000",
			favIconUrl: null,
			isWish: false,
		});
		expect(chain.insert).toHaveBeenCalledWith(
			expect.objectContaining({
				title: "M28 계약서.pdf",
				url: "file:///U:/docs/a.pdf",
				memo: "본문",
				favIconUrl: null,
				isWish: false,
				page_key: expect.not.stringContaining("\u0000"),
			}),
		);
	});

	it("updateMemo는 문자열 필드의 NUL을 지운다", async () => {
		const { service, chain } = createService();
		await service.updateMemo({
			id: 1,
			request: { memo: "a\u0000b", isStar: true },
		});
		expect(chain.update).toHaveBeenCalledWith({ memo: "ab", isStar: true });
	});

	it("upsertMemos는 행마다 NUL을 지운다", async () => {
		const { service, chain } = createService();
		await service.upsertMemos([
			{ id: 1, memo: "x\u0000", title: "t", url: "https://a.com" },
		] as never);
		expect(chain.upsert).toHaveBeenCalledWith([
			expect.objectContaining({ memo: "x", title: "t" }),
		]);
	});
});

describe("MemoService.getMemosBySamePath", () => {
	const createDeferredService = () => {
		const pending: {
			filter: string;
			resolve: (value: { data: unknown[] | null; error: unknown }) => void;
		}[] = [];
		const createChain = () => {
			let filter = "";
			const chain: Record<string, unknown> = {};
			for (const name of ["select", "is", "gt", "order"]) {
				chain[name] = () => chain;
			}
			chain.like = (column: string) => {
				filter ||= column === "page_key" ? "like" : filter;
				return chain;
			};
			chain.eq = () => {
				filter = "empty";
				return chain;
			};
			chain.limit = () =>
				new Promise((resolve) => pending.push({ filter, resolve }));
			return chain;
		};
		const client = {
			schema: () => ({ from: () => createChain() }),
		} as never;
		return { service: new MemoService(client), pending };
	};
	const memoRow = (id: number, url: string, page_key: string) => ({
		id,
		url,
		page_key,
		updated_at: `2026-12-0${id}`,
	});

	it("page_key 조회와 빈 page_key 조회를 서로 기다리지 않고 함께 보낸다", async () => {
		const { service, pending } = createDeferredService();
		const result = service.getMemosBySamePath("https://a.com/post?x=1");
		await vi.waitFor(() => expect(pending).toHaveLength(2));
		expect(pending.map((request) => request.filter).sort()).toEqual([
			"empty",
			"like",
		]);
		for (const request of pending) {
			request.resolve({
				data:
					request.filter === "like"
						? [memoRow(1, "https://a.com/post?x=1", "https://a.com/post?x=1")]
						: [memoRow(2, "https://a.com/post?x=2", "")],
				error: null,
			});
		}
		const { data, error } = await result;
		expect(error).toBeNull();
		expect(data?.map((memo) => memo.id)).toEqual([2, 1]);
	});

	it("한쪽 조회가 실패하면 결과 없이 그 오류를 돌려준다", async () => {
		const { service, pending } = createDeferredService();
		const result = service.getMemosBySamePath("https://a.com/post");
		await vi.waitFor(() => expect(pending).toHaveLength(2));
		const failure = { message: "failed" };
		for (const request of pending) {
			request.resolve(
				request.filter === "empty"
					? { data: null, error: failure }
					: { data: [], error: null },
			);
		}
		expect(await result).toEqual({ data: null, error: failure });
	});
});
