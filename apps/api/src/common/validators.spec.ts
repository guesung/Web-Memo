import { validate } from "class-validator";
import { IsOptionalBoolean, IsTimeZone, isTimeZone } from "./validators.js";

class Sample {
	@IsOptionalBoolean()
	flag?: boolean;

	@IsTimeZone()
	zone?: string;
}

const check = async (value: Partial<Sample>) =>
	(await validate(Object.assign(new Sample(), value))).map(
		(failure) => failure.property,
	);

describe("validators", () => {
	it("IsOptionalBoolean: 빼면 통과, null·문자열은 거절", async () => {
		expect(await check({ zone: "UTC" })).toEqual([]);
		expect(await check({ zone: "UTC", flag: false })).toEqual([]);
		expect(await check({ zone: "UTC", flag: null as never })).toEqual(["flag"]);
		expect(await check({ zone: "UTC", flag: "true" as never })).toEqual([
			"flag",
		]);
	});

	it("isTimeZone: 시간대 이름만 통과", () => {
		expect(isTimeZone("Asia/Seoul")).toBe(true);
		expect(isTimeZone("UTC")).toBe(true);
		expect(isTimeZone("Mars/Base")).toBe(false);
		expect(isTimeZone("")).toBe(false);
		expect(isTimeZone(9)).toBe(false);
	});
});
