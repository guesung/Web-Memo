import {
	type ExecutionContext,
	HttpException,
	HttpStatus,
} from "@nestjs/common";
import type { Request } from "express";
import {
	FEEDBACK_LIMIT_PER_MINUTE,
	FeedbackRateLimitGuard,
	readClientIp,
} from "./feedback-rate-limit.guard.js";

const createContext = (
	headers: Record<string, string>,
	remote = "10.0.0.9",
) => {
	const response = { setHeader: vi.fn() };
	const request = {
		header: (name: string) => headers[name.toLowerCase()],
		socket: { remoteAddress: remote },
	};
	const context = {
		switchToHttp: () => ({
			getRequest: () => request,
			getResponse: () => response,
		}),
	} as unknown as ExecutionContext;

	return { context, response, request };
};

describe("FeedbackRateLimitGuard", () => {
	it("IP당 한도까지 통과시키고 넘으면 429와 Retry-After를 준다", () => {
		const guard = new FeedbackRateLimitGuard();
		const headers = { "x-real-ip": "1.1.1.1" };

		for (let index = 0; index < FEEDBACK_LIMIT_PER_MINUTE; index += 1) {
			expect(guard.canActivate(createContext(headers).context)).toBe(true);
		}

		const { context, response } = createContext(headers);
		const error = (() => {
			try {
				guard.canActivate(context);
			} catch (caught) {
				return caught as HttpException;
			}
		})();

		expect(error).toBeInstanceOf(HttpException);
		expect(error?.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
		expect(error?.getResponse()).toEqual({ error: "rate_limited" });
		expect(response.setHeader).toHaveBeenCalledWith(
			"Retry-After",
			expect.stringMatching(/^\d+$/),
		);
	});

	it("다른 IP는 영향을 받지 않는다", () => {
		const guard = new FeedbackRateLimitGuard();

		for (let index = 0; index < FEEDBACK_LIMIT_PER_MINUTE; index += 1) {
			guard.canActivate(createContext({ "x-real-ip": "1.1.1.1" }).context);
		}

		expect(
			guard.canActivate(createContext({ "x-real-ip": "2.2.2.2" }).context),
		).toBe(true);
	});

	it("readClientIp: X-Real-IP를 먼저, 없으면 소켓 주소", () => {
		expect(
			readClientIp(
				createContext({ "x-real-ip": " 1.2.3.4 " })
					.request as unknown as Request,
			),
		).toBe("1.2.3.4");
		expect(readClientIp(createContext({}).request as unknown as Request)).toBe(
			"10.0.0.9",
		);
	});
});
