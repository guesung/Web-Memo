import {
	INSERT_COLUMNS,
	InvalidMemoError,
	pageKeyOf,
	toPayload,
	UPDATE_COLUMNS,
	UPSERT_COLUMNS,
} from "./memo-write-payload.js";

describe("toPayload", () => {
	it("허용한 열만 담고 undefined는 뺀다. null은 값이다", () => {
		expect(
			toPayload(
				{
					title: "t",
					isWish: null,
					impression: undefined,
					user_id: "x",
					is_public: true,
				},
				INSERT_COLUMNS,
			),
		).toEqual({ title: "t", isWish: null });
	});

	it("문자열의 NUL(U+0000)을 지운다", () => {
		expect(
			toPayload({ title: "a\u0000b", memo: "\u0000" }, INSERT_COLUMNS),
		).toEqual({
			title: "ab",
			memo: "",
		});
	});

	it("소유자·id는 새 메모와 수정에서 받지 않고, id·deleted_at은 일괄 저장만 받는다", () => {
		expect(INSERT_COLUMNS).not.toContain("user_id");
		expect(INSERT_COLUMNS).not.toContain("page_key");
		expect(UPDATE_COLUMNS).not.toContain("user_id");
		expect(UPDATE_COLUMNS).not.toContain("id");
		expect(UPSERT_COLUMNS).toEqual(
			expect.arrayContaining(["id", "deleted_at"]),
		);
		expect(UPSERT_COLUMNS).not.toContain("user_id");
		for (const columns of [INSERT_COLUMNS, UPDATE_COLUMNS, UPSERT_COLUMNS]) {
			expect(columns).not.toEqual(expect.arrayContaining(["is_public"]));
		}
	});
});

describe("pageKeyOf", () => {
	it("주소에서 page_key를 만들고 형식이 틀리면 InvalidMemoError", () => {
		expect(pageKeyOf("https://a.com/p?utm_source=x")).toBe("https://a.com/p");
		expect(() => pageKeyOf("nope")).toThrow(InvalidMemoError);
	});
});
