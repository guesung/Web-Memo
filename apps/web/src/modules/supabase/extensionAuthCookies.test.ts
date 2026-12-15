import { describe, expect, it } from "vitest";

import { getExtensionAuthCookiesToSet } from "./extensionAuthCookies";

const session = { access_token: "access-1", refresh_token: "refresh-1" };
const cookiesOf = (values: Record<string, string>) => (name: string) =>
	values[name];

describe("getExtensionAuthCookiesToSet", () => {
	it("쿠키 값이 현재 세션과 다르면 두 쿠키를 1년 속성으로 돌려준다", () => {
		const result = getExtensionAuthCookiesToSet({
			session,
			getCookie: cookiesOf({ access_token: "old", refresh_token: "old" }),
			secure: true,
		});

		expect(result.map(({ name, value }) => [name, value])).toEqual([
			["access_token", "access-1"],
			["refresh_token", "refresh-1"],
		]);
		for (const { options } of result) {
			expect(options).toEqual({
				maxAge: 3600 * 24 * 365,
				httpOnly: true,
				secure: true,
				sameSite: "lax",
				path: "/",
			});
		}
	});

	it("쿠키가 없으면 심는다", () => {
		const result = getExtensionAuthCookiesToSet({
			session,
			getCookie: cookiesOf({}),
			secure: false,
		});

		expect(result).toHaveLength(2);
		expect(result[0].options.secure).toBe(false);
	});

	it("한쪽만 다르면 다른 쪽만 돌려준다", () => {
		const result = getExtensionAuthCookiesToSet({
			session,
			getCookie: cookiesOf({ access_token: "access-1", refresh_token: "old" }),
			secure: true,
		});

		expect(result.map(({ name }) => name)).toEqual(["refresh_token"]);
	});

	it("값이 같으면 아무것도 돌려주지 않는다", () => {
		const result = getExtensionAuthCookiesToSet({
			session,
			getCookie: cookiesOf({
				access_token: "access-1",
				refresh_token: "refresh-1",
			}),
			secure: true,
		});

		expect(result).toEqual([]);
	});

	it("세션이 없으면 아무것도 돌려주지 않는다", () => {
		const result = getExtensionAuthCookiesToSet({
			session: null,
			getCookie: cookiesOf({ access_token: "old", refresh_token: "old" }),
			secure: true,
		});

		expect(result).toEqual([]);
	});
});
