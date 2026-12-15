import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	changeOfflineMemoQueue,
	readOfflineMemoQueue,
} from "./offlineMemoQueueStorage";

const key = "offlineMemoQueue";
let raw: unknown;
let set: ReturnType<typeof vi.fn>;

const legacyItem = {
	userId: "user-a",
	url: "https://example.com/a",
	baseUpdatedAt: null,
	data: {
		title: "title",
		memo: "draft",
		impression: "",
		actionItem: "",
		tabInfo: { title: "tab", url: "https://example.com/a" },
	},
	queuedAt: 1,
};

beforeEach(() => {
	raw = undefined;
	set = vi.fn(async (values: Record<string, unknown>) => {
		raw = values[key];
	});
	vi.stubGlobal("chrome", {
		storage: {
			local: {
				get: async () => ({ [key]: raw }),
				set,
			},
		},
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("offline memo queue storage", () => {
	it("Web Locks가 없으면 읽기와 변경을 잠금 없이 진행하지 않는다", async () => {
		vi.stubGlobal("navigator", { locks: undefined });
		raw = [legacyItem];
		await expect(readOfflineMemoQueue()).rejects.toThrow(
			"Web Locks unavailable",
		);
		await expect(
			changeOfflineMemoQueue(() => ({
				items: [],
				result: undefined,
				changed: true,
			})),
		).rejects.toThrow("Web Locks unavailable");
		expect(raw).toEqual([legacyItem]);
		expect(set).not.toHaveBeenCalled();
	});

	it("레거시 revision을 한 번만 부여하고 내용을 보존한다", async () => {
		raw = [legacyItem];
		const first = await readOfflineMemoQueue();
		const second = await readOfflineMemoQueue();
		expect(first[0]).toMatchObject(legacyItem);
		expect(first[0].revision).toEqual(expect.any(String));
		expect(second[0].revision).toBe(first[0].revision);
		expect(set).toHaveBeenCalledTimes(1);
	});

	it("손상 데이터는 읽기와 변경을 거부하고 원본을 보존한다", async () => {
		raw = [legacyItem, { userId: "unknown" }];
		await expect(readOfflineMemoQueue()).rejects.toThrow(
			"Invalid offline memo queue storage",
		);
		await expect(
			changeOfflineMemoQueue(() => ({
				items: [],
				result: undefined,
				changed: true,
			})),
		).rejects.toThrow("Invalid offline memo queue storage");
		expect(raw).toEqual([legacyItem, { userId: "unknown" }]);
		expect(set).not.toHaveBeenCalled();
	});

	it("migration 저장 실패 시 원본을 보존하고 다음 읽기에서 재시도한다", async () => {
		raw = [legacyItem];
		set.mockRejectedValueOnce(new Error("set failed"));
		await expect(readOfflineMemoQueue()).rejects.toThrow("set failed");
		expect(raw).toEqual([legacyItem]);
		expect((await readOfflineMemoQueue())[0].data.memo).toBe("draft");
	});

	describe("저장된 항목 검사", () => {
		const withData = (data: Record<string, unknown>) => ({
			...legacyItem,
			data: { ...legacyItem.data, ...data },
		});
		const withTabInfo = (tabInfo: Record<string, unknown>) =>
			withData({ tabInfo: { ...legacyItem.data.tabInfo, ...tabInfo } });

		it.each<[string, unknown]>([
			["배열 항목", [legacyItem]],
			["data가 배열", { ...legacyItem, data: [] }],
			["userId가 문자열이 아님", { ...legacyItem, userId: 1 }],
			["userId가 빈 문자열", { ...legacyItem, userId: "" }],
			["url이 문자열이 아님", { ...legacyItem, url: 1 }],
			["url이 빈 문자열", { ...legacyItem, url: "" }],
			["memoId가 정수가 아님", { ...legacyItem, memoId: 1.5 }],
			["memoId가 숫자가 아님", { ...legacyItem, memoId: "1" }],
			["baseUpdatedAt이 숫자", { ...legacyItem, baseUpdatedAt: 1 }],
			["queuedAt이 숫자가 아님", { ...legacyItem, queuedAt: "1" }],
			[
				"queuedAt이 무한대",
				{ ...legacyItem, queuedAt: Number.POSITIVE_INFINITY },
			],
			["revision이 빈 문자열", { ...legacyItem, revision: "" }],
			["revision이 문자열이 아님", { ...legacyItem, revision: 1 }],
			["originUrl이 빈 문자열", { ...legacyItem, originUrl: "" }],
			["originUrl이 문자열이 아님", { ...legacyItem, originUrl: 1 }],
			["originMemoId가 정수가 아님", { ...legacyItem, originMemoId: 1.5 }],
			["originMemoId가 숫자가 아님", { ...legacyItem, originMemoId: "1" }],
			["title이 문자열이 아님", withData({ title: 1 })],
			["memo가 문자열이 아님", withData({ memo: 1 })],
			["impression이 문자열이 아님", withData({ impression: 1 })],
			["actionItem이 문자열이 아님", withData({ actionItem: 1 })],
			["tabInfo가 없음", withData({ tabInfo: undefined })],
			["tabInfo.title이 문자열이 아님", withTabInfo({ title: 1 })],
			["tabInfo.url이 문자열이 아님", withTabInfo({ url: 1 })],
			["tabInfo.url이 빈 문자열", withTabInfo({ url: "" })],
			["favIconUrl이 문자열이 아님", withTabInfo({ favIconUrl: 1 })],
		])("%s이면 저장소 전체를 손상으로 보고 거부한다", async (_, item) => {
			raw = [legacyItem, item];
			await expect(readOfflineMemoQueue()).rejects.toThrow(
				"Invalid offline memo queue storage",
			);
			expect(set).not.toHaveBeenCalled();
		});

		it("선택 필드를 올바른 형태로 채운 항목은 받아들인다", async () => {
			const { baseUpdatedAt: _, ...withoutBase } = legacyItem;
			const full = {
				...legacyItem,
				memoId: 7,
				baseUpdatedAt: "2026-01-01T00:00:00Z",
				revision: "r1",
				originUrl: "https://example.com/origin",
				originMemoId: 3,
				data: {
					...legacyItem.data,
					tabInfo: {
						...legacyItem.data.tabInfo,
						favIconUrl: "https://example.com/i.png",
					},
				},
			};
			raw = [full, { ...withoutBase, revision: "r2" }];

			await expect(readOfflineMemoQueue()).resolves.toEqual(raw);
			expect(set).not.toHaveBeenCalled();
		});
	});

	describe("revision 부여", () => {
		it("일부 항목에만 revision이 없어도 빠진 항목에 부여하고 기존 revision은 지킨다", async () => {
			raw = [{ ...legacyItem, revision: "kept" }, legacyItem];
			const items = await readOfflineMemoQueue();

			expect(items[0].revision).toBe("kept");
			expect(items[1].revision).toEqual(expect.any(String));
			expect(set).toHaveBeenCalledTimes(1);
			expect(raw).toEqual(items);
		});

		it("변경이 없어도 새로 부여한 revision은 저장해 다음 읽기와 같게 한다", async () => {
			raw = [{ ...legacyItem, revision: "kept" }, legacyItem];
			const revision = await changeOfflineMemoQueue((items) => ({
				items,
				result: items[1].revision,
				changed: false,
			}));

			expect(set).toHaveBeenCalledTimes(1);
			expect((await readOfflineMemoQueue())[1].revision).toBe(revision);
		});

		it("전부 revision이 없을 때도 변경 없이 부여한 revision을 저장한다", async () => {
			raw = [legacyItem];
			await changeOfflineMemoQueue((items) => ({
				items,
				result: undefined,
				changed: false,
			}));

			expect(set).toHaveBeenCalledTimes(1);
		});
	});
});
