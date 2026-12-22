import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	InternalServerErrorException,
	Logger,
	NotFoundException,
} from "@nestjs/common";
import { InvalidInputError, runDb } from "./db-errors.js";

const logger = { error: vi.fn() } as unknown as Logger;
const codes = { invalid: "invalid_x", notFound: "x_not_found" };

const sqlError = (code: string) => ({
	meta: { driverAdapterError: { cause: { originalCode: code } } },
});

describe("runDb", () => {
	it("성공하면 결과를 그대로 돌려준다", async () => {
		await expect(runDb(logger, "작업", codes, async () => 1)).resolves.toBe(1);
	});

	it("InvalidInputError는 400이고 메시지를 싣는다", async () => {
		const error = await runDb(logger, "작업", codes, async () => {
			throw new InvalidInputError("바꿀 필드가 없습니다");
		}).catch((caught) => caught);

		expect(error).toBeInstanceOf(BadRequestException);
		expect(error.getResponse()).toEqual({
			error: "invalid_x",
			message: "바꿀 필드가 없습니다",
		});
	});

	it.each(["22023", "22P05", "23502", "23503"])(
		"SQLSTATE %s는 400",
		async (code) => {
			const error = await runDb(logger, "작업", codes, async () => {
				throw sqlError(code);
			}).catch((caught) => caught);

			expect(error).toBeInstanceOf(BadRequestException);
			expect(error.getResponse()).toMatchObject({ error: "invalid_x" });
		},
	);

	it("23505는 409, 코드는 도메인이 정한다", async () => {
		const error = await runDb(
			logger,
			"작업",
			{ ...codes, conflict: "dup" },
			async () => {
				throw sqlError("23505");
			},
		).catch((caught) => caught);

		expect(error).toBeInstanceOf(ConflictException);
		expect(error.getResponse()).toEqual({ error: "dup" });
	});

	it("P0002는 notFound 코드가 있을 때만 404", async () => {
		const notFound = await runDb(logger, "작업", codes, async () => {
			throw sqlError("P0002");
		}).catch((caught) => caught);

		expect(notFound).toBeInstanceOf(NotFoundException);
		expect(notFound.getResponse()).toEqual({ error: "x_not_found" });

		const internal = await runDb(
			logger,
			"작업",
			{ invalid: "invalid_x" },
			async () => {
				throw sqlError("P0002");
			},
		).catch((caught) => caught);

		expect(internal).toBeInstanceOf(InternalServerErrorException);
	});

	it("23514는 checkViolation 코드가 있을 때만 409", async () => {
		const conflict = await runDb(
			logger,
			"작업",
			{ ...codes, checkViolation: "limit" },
			async () => {
				throw sqlError("23514");
			},
		).catch((caught) => caught);

		expect(conflict).toBeInstanceOf(ConflictException);
		expect(conflict.getResponse()).toEqual({ error: "limit" });

		const internal = await runDb(logger, "작업", codes, async () => {
			throw sqlError("23514");
		}).catch((caught) => caught);

		expect(internal).toBeInstanceOf(InternalServerErrorException);
	});

	it("작업이 던진 HttpException은 500으로 바꾸지 않고 그대로 통과시킨다", async () => {
		const forbidden = new ForbiddenException({ error: "nope" });

		await expect(
			runDb(logger, "작업", codes, async () => {
				throw forbidden;
			}),
		).rejects.toBe(forbidden);
	});

	it("그 밖의 오류는 500이고 내부 정보를 싣지 않고 로그를 남긴다", async () => {
		const error = await runDb(logger, "작업", codes, async () => {
			throw new Error("connection refused: secret-host");
		}).catch((caught) => caught);

		expect(error).toBeInstanceOf(InternalServerErrorException);
		expect(JSON.stringify(error.getResponse())).not.toContain("secret-host");
		expect(logger.error).toHaveBeenCalledWith(
			expect.stringContaining("작업 실패"),
		);
	});
});
