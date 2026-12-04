import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	storage: new Map<string, string>(),
	getSession: vi.fn(),
	getMemoByUrl: vi.fn(),
	insertMemo: vi.fn(),
	getUnsyncedMemos: vi.fn(),
	markAsSynced: vi.fn(),
	clearSyncedMemos: vi.fn(),
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
	default: {
		getItem: vi.fn(async (key: string) => mocks.storage.get(key) ?? null),
		setItem: vi.fn(async (key: string, value: string) => {
			mocks.storage.set(key, value);
		}),
	},
}));
vi.mock("@/lib/supabase/client", () => ({
	supabase: { auth: { getSession: mocks.getSession } },
}));
vi.mock("@web-memo/shared/utils/services", () => ({
	MemoService: class {
		getMemoByUrl = mocks.getMemoByUrl;
		insertMemo = mocks.insertMemo;
	},
}));
vi.mock("./localMemo", () => ({
	getUnsyncedMemos: mocks.getUnsyncedMemos,
	markAsSynced: mocks.markAsSynced,
	clearSyncedMemos: mocks.clearSyncedMemos,
}));

import { getPendingMemoSyncs, syncMemosToSupabase } from "./syncService";

beforeEach(() => {
	vi.clearAllMocks();
	mocks.storage.clear();
	mocks.getSession.mockResolvedValue({
		data: { session: { user: { id: "user" } } },
	});
	mocks.getUnsyncedMemos.mockResolvedValue([
		{
			id: "local-1",
			url: "https://example.com",
			title: "Draft",
			memo: "Keep this draft",
		},
	]);
	mocks.getMemoByUrl.mockResolvedValue({ data: [], error: null });
	mocks.insertMemo.mockResolvedValue({ data: [{ id: 1 }], error: null });
});

/** 로컬 메모가 지워지거나 동기화 완료로 처리되지 않았는지 확인한다. */
const expectLocalMemoKept = () => {
	expect(mocks.markAsSynced).not.toHaveBeenCalled();
	expect(mocks.clearSyncedMemos).not.toHaveBeenCalled();
};

describe("로컬 메모 동기화 — 실패해도 로컬 메모를 지우지 않는다", () => {
	it("클라우드 저장 한도(PT402) 거절은 로컬 메모를 남기고 한도로 센다", async () => {
		mocks.insertMemo.mockResolvedValue({
			data: null,
			error: { code: "PT402", message: "MEMO_LIMIT" },
		});

		expect(await syncMemosToSupabase()).toEqual({
			synced: 0,
			failed: 1,
			limited: 1,
		});
		expectLocalMemoKept();
		expect(await getPendingMemoSyncs()).toEqual([
			expect.objectContaining({ localId: "local-1", reason: "memo-limit" }),
		]);
	});

	it("RLS 거절(42501)은 로컬 메모를 남기고 한도로 세지 않는다", async () => {
		mocks.insertMemo.mockResolvedValue({
			data: null,
			error: { code: "42501", message: "row-level security violation" },
		});

		expect(await syncMemosToSupabase()).toEqual({
			synced: 0,
			failed: 1,
			limited: 0,
		});
		expectLocalMemoKept();
		expect(await getPendingMemoSyncs()).toEqual([
			expect.objectContaining({ reason: "save-error" }),
		]);
	});

	it("네트워크 실패(예외)는 로컬 메모를 남긴다", async () => {
		mocks.insertMemo.mockRejectedValue(new TypeError("Network request failed"));

		expect(await syncMemosToSupabase()).toEqual({
			synced: 0,
			failed: 1,
			limited: 0,
		});
		expectLocalMemoKept();
	});

	it("후보 조회 실패는 저장 허락으로 보지 않고 로컬 메모를 남긴다", async () => {
		mocks.getMemoByUrl.mockResolvedValue({
			data: null,
			error: { message: "offline" },
		});

		expect(await syncMemosToSupabase()).toEqual({
			synced: 0,
			failed: 1,
			limited: 0,
		});
		expect(mocks.insertMemo).not.toHaveBeenCalled();
		expectLocalMemoKept();
	});

	it("오류가 없어도 저장 결과 행을 확인하지 못하면 완료로 처리하지 않는다", async () => {
		for (const data of [[], null]) {
			mocks.insertMemo.mockResolvedValue({ data, error: null });

			expect(await syncMemosToSupabase()).toEqual({
				synced: 0,
				failed: 1,
				limited: 0,
			});
			expectLocalMemoKept();
		}
	});

	it("일부만 한도에 걸리면 저장이 확인된 항목만 동기화 완료로 처리한다", async () => {
		mocks.getUnsyncedMemos.mockResolvedValue([
			{ id: "local-1", url: "https://a.example", title: "A", memo: "a" },
			{ id: "local-2", url: "https://b.example", title: "B", memo: "b" },
		]);
		mocks.insertMemo
			.mockResolvedValueOnce({ data: [{ id: 1 }], error: null })
			.mockResolvedValueOnce({
				data: null,
				error: { code: "PT402", message: "MEMO_LIMIT" },
			});

		expect(await syncMemosToSupabase()).toEqual({
			synced: 1,
			failed: 1,
			limited: 1,
		});
		expect(mocks.markAsSynced).toHaveBeenCalledWith(["local-1"]);
		expect(await getPendingMemoSyncs()).toEqual([
			expect.objectContaining({ localId: "local-2", reason: "memo-limit" }),
		]);
	});

	it("서버가 저장 결과를 확인해 준 항목만 동기화 완료로 처리한다", async () => {
		expect(await syncMemosToSupabase()).toEqual({
			synced: 1,
			failed: 0,
			limited: 0,
		});
		expect(mocks.markAsSynced).toHaveBeenCalledWith(["local-1"]);
		expect(await getPendingMemoSyncs()).toEqual([]);
	});
});
