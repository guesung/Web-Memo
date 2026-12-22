import type { Request } from "express";
import { readClientIp } from "./client-ip.js";

const createRequest = (headers: Record<string, string>, remote?: string) =>
	({
		header: (name: string) => headers[name.toLowerCase()],
		socket: { remoteAddress: remote },
	}) as unknown as Request;

describe("readClientIp", () => {
	it("Caddy가 덮어쓴 X-Real-IP를 가장 먼저 본다", () => {
		expect(
			readClientIp(
				createRequest({
					"x-real-ip": " 1.2.3.4 ",
					"cf-connecting-ip": "5.5.5.5",
					"x-forwarded-for": "6.6.6.6",
				}),
			),
		).toBe("1.2.3.4");
	});

	it("X-Real-IP가 없으면 CF-Connecting-IP, 그다음 X-Forwarded-For의 첫 값", () => {
		expect(
			readClientIp(
				createRequest({
					"cf-connecting-ip": "5.5.5.5",
					"x-forwarded-for": "6.6.6.6",
				}),
			),
		).toBe("5.5.5.5");
		expect(
			readClientIp(createRequest({ "x-forwarded-for": "6.6.6.6, 7.7.7.7" })),
		).toBe("6.6.6.6");
	});

	it("헤더가 모두 없으면 소켓 주소, 그것도 없으면 unknown", () => {
		expect(readClientIp(createRequest({}, "10.0.0.9"))).toBe("10.0.0.9");
		expect(readClientIp(createRequest({}))).toBe("unknown");
	});
});
