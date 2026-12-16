import { describe, expect, it, vi } from "vitest";
import { resolveViewChangeParams } from ".";

vi.mock("@web-memo/shared/modules/analytics", () => ({
	analytics: { trackEvent: vi.fn() },
}));

describe("view_change 메모 보기 방식", () => {
	it("메모 목록에서 view 쿼리를 grid/list/domain으로 분류한다", () => {
		for (const [query, layout] of [
			["", "grid"],
			["view=list", "list"],
			["view=domain", "domain"],
			["view=unexpected", "grid"],
		]) {
			expect(
				resolveViewChangeParams("/en/memos", new URLSearchParams(query)),
			).toEqual({
				view: "all",
				layout,
			});
		}
	});

	it("위시·중요·읽는 중은 경로로 정하고 쿼리는 보지 않는다", () => {
		expect(
			resolveViewChangeParams(
				"/en/memos/wish",
				new URLSearchParams("category=Work&view=domain"),
			),
		).toEqual({ view: "wish", layout: "domain" });
		expect(
			resolveViewChangeParams(
				"/en/memos/star",
				new URLSearchParams("isWish=true&view=list"),
			),
		).toEqual({ view: "star", layout: "list" });
		expect(
			resolveViewChangeParams(
				"/en/memos/reading",
				new URLSearchParams("view=domain"),
			),
		).toEqual({ view: "reading", layout: "domain" });
	});

	it("내 메모에서는 category 쿼리가 있을 때만 category다", () => {
		expect(
			resolveViewChangeParams(
				"/ko/memos",
				new URLSearchParams("category=Work&view=list"),
			),
		).toEqual({ view: "category", layout: "list" });
		expect(
			resolveViewChangeParams("/ko/memos", new URLSearchParams("isWish=true")),
		).toEqual({ view: "all", layout: "grid" });
	});

	it("즐겨찾기·하이라이트·휴지통·설정은 경로 이름 그대로다", () => {
		for (const [path, view] of [
			["/en/favorites", "favorites"],
			["/en/highlights", "highlights"],
			["/en/memos/trash", "trash"],
			["/en/memos/setting", "setting"],
		]) {
			expect(
				resolveViewChangeParams(path, new URLSearchParams("category=Work")),
			).toEqual({ view });
		}
	});

	it("목록 외 경로에는 layout을 붙이지 않는다", () => {
		for (const path of [
			"/en/memos/setting",
			"/en/memos/trash",
			"/en/highlights",
			"/en/favorites",
		]) {
			expect(
				resolveViewChangeParams(path, new URLSearchParams("view=domain")),
			).not.toHaveProperty("layout");
		}
	});
});
