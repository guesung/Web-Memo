import { beforeEach, describe, expect, it, vi } from "vitest";
import { LocalHighlightService } from "../../highlightStore/localHighlightService";
import { LocalMemoService } from "../../memoStore/localMemoService";
import {
	countPendingGuestMemos,
	migrateGuestData,
	OFFLINE_MEMO_QUEUE_STORAGE_KEY,
} from "../guestMigration";

const stored: Record<string, unknown> = {};

const ok = { error: null };

const memoRequest = (url: string, extra: Record<string, unknown> = {}) => ({
	user_id: "",
	url,
	title: "제목",
	memo: `메모 ${url}`,
	...extra,
});

const highlightRequest = (url: string) => ({
	user_id: "",
	url,
	title: "제목",
	exact_text: "선택한 문장",
	color: "yellow",
});

describe("guestMigration", () => {
	let memoService: LocalMemoService;
	let highlightService: LocalHighlightService;

	beforeEach(() => {
		for (const key of Object.keys(stored)) delete stored[key];
		vi.stubGlobal("navigator", { locks: undefined });
		vi.stubGlobal("chrome", {
			storage: {
				local: {
					get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
					set: vi.fn(async (items: Record<string, unknown>) => {
						Object.assign(stored, structuredClone(items));
					}),
					getBytesInUse: vi.fn(async () => 0),
				},
			},
		});
		memoService = new LocalMemoService();
		highlightService = new LocalHighlightService();
	});

	it("메모를 먼저, 하이라이트를 나중에 넣고 성공한 항목을 기기에서 지운다", async () => {
		const order: string[] = [];
		await highlightService.insertHighlight(highlightRequest("https://a.com/p"));
		await memoService.insertMemo(
			memoRequest("https://a.com/p", { isWish: true, isStar: true }),
		);
		const insertMemo = vi.fn(async () => {
			order.push("memo");
			return ok;
		});
		const insertHighlight = vi.fn(async () => {
			order.push("highlight");
			return ok;
		});

		const result = await migrateGuestData(
			{
				userId: "u1",
				memoStore: { insertMemo } as never,
				highlightStore: { insertHighlight } as never,
			},
			memoService,
			highlightService,
		);

		expect(order).toEqual(["memo", "highlight"]);
		expect(insertMemo).toHaveBeenCalledWith(
			expect.objectContaining({
				user_id: "u1",
				isWish: true,
				isStar: true,
				memo: "메모 https://a.com/p",
			}),
		);
		expect(insertMemo.mock.calls[0][0]).not.toHaveProperty("id");
		expect(result).toMatchObject({
			migratedMemoCount: 1,
			failedMemoCount: 0,
			migratedHighlightCount: 1,
			failedHighlightCount: 0,
		});
		expect(await memoService.getMemosClaimedBy("u1")).toHaveLength(0);
		expect(await highlightService.getHighlightsClaimedBy("u1")).toHaveLength(0);
	});

	it("실패한 항목만 기기에 남기고, 다음 실행이 이어서 옮긴다", async () => {
		await memoService.insertMemo(memoRequest("https://a.com/1"));
		await memoService.insertMemo(memoRequest("https://a.com/2"));
		const insertMemo = vi
			.fn()
			.mockResolvedValueOnce(ok)
			.mockResolvedValueOnce({ error: { message: "fail" } })
			.mockResolvedValue(ok);
		const params = {
			userId: "u1",
			memoStore: { insertMemo } as never,
			highlightStore: { insertHighlight: vi.fn() } as never,
		};

		const first = await migrateGuestData(params, memoService, highlightService);
		expect(first).toMatchObject({ migratedMemoCount: 1, failedMemoCount: 1 });
		expect(await memoService.getMemosClaimedBy("u1")).toHaveLength(1);

		const second = await migrateGuestData(
			params,
			memoService,
			highlightService,
		);
		expect(second).toMatchObject({ migratedMemoCount: 1, failedMemoCount: 0 });
		expect(await memoService.getMemosClaimedBy("u1")).toHaveLength(0);
	});

	it("저장소가 던져도 그 항목의 실패로만 센다", async () => {
		await memoService.insertMemo(memoRequest("https://a.com/1"));
		const result = await migrateGuestData(
			{
				userId: "u1",
				memoStore: {
					insertMemo: vi
						.fn()
						.mockRejectedValue(new TypeError("Failed to fetch")),
				} as never,
				highlightStore: { insertHighlight: vi.fn() } as never,
			},
			memoService,
			highlightService,
		);

		expect(result.failedMemoCount).toBe(1);
	});

	it("메모가 남은 페이지의 하이라이트는 넣지 않아 서버가 빈 메모를 만들지 않게 한다", async () => {
		await memoService.insertMemo(memoRequest("https://a.com/p"));
		await highlightService.insertHighlight(
			highlightRequest("https://a.com/p?utm_source=x"),
		);
		await highlightService.insertHighlight(
			highlightRequest("https://b.com/no-memo"),
		);
		const insertHighlight = vi.fn(async () => ok);

		const result = await migrateGuestData(
			{
				userId: "u1",
				memoStore: {
					insertMemo: vi.fn(async () => ({ error: { message: "fail" } })),
				} as never,
				highlightStore: { insertHighlight } as never,
			},
			memoService,
			highlightService,
		);

		// 기기에 메모가 없는 페이지의 하이라이트는 서버 트리거가 만드는 메모를 그대로 둔다.
		expect(insertHighlight).toHaveBeenCalledTimes(1);
		expect(insertHighlight).toHaveBeenCalledWith(
			expect.objectContaining({ url: "https://b.com/no-memo" }),
		);
		expect(result).toMatchObject({
			failedHighlightCount: 1,
			migratedHighlightCount: 1,
		});
	});

	it("다른 계정으로 귀속된 항목은 옮기지 않고 비로그인 화면에도 보이지 않는다", async () => {
		await memoService.insertMemo(memoRequest("https://a.com/1"));
		await memoService.claimForUser("other");
		const insertMemo = vi.fn(async () => ok);

		const result = await migrateGuestData(
			{
				userId: "u1",
				memoStore: { insertMemo } as never,
				highlightStore: { insertHighlight: vi.fn() } as never,
			},
			memoService,
			highlightService,
		);

		expect(insertMemo).not.toHaveBeenCalled();
		expect(result.migratedMemoCount).toBe(0);
		expect(await memoService.getMemoByUrl("https://a.com/1")).toMatchObject({
			data: [],
		});
		expect(await memoService.getMemosClaimedBy("other")).toHaveLength(1);
	});

	it("이미 다른 탭이 이전 중이면 건너뛴다", async () => {
		vi.stubGlobal("navigator", {
			locks: { request: vi.fn(async (_n, _o, callback) => callback(null)) },
		});
		const insertMemo = vi.fn();

		const result = await migrateGuestData(
			{
				userId: "u1",
				memoStore: { insertMemo } as never,
				highlightStore: { insertHighlight: vi.fn() } as never,
			},
			memoService,
			highlightService,
		);

		expect(result.isSkipped).toBe(true);
		expect(insertMemo).not.toHaveBeenCalled();
	});

	it("미전송 개수는 기기 메모와 이 계정의 오프라인 대기열을 센다", async () => {
		await memoService.insertMemo(memoRequest("https://a.com/1"));
		await memoService.insertMemo(memoRequest("https://a.com/2"));
		await memoService.claimForUser("other");
		await memoService.insertMemo(memoRequest("https://a.com/3"));
		stored[OFFLINE_MEMO_QUEUE_STORAGE_KEY] = [
			{ userId: "u1" },
			{ userId: "other" },
		];

		expect(await countPendingGuestMemos("u1", memoService)).toBe(2);
	});
});
