import {
	BadRequestException,
	ConflictException,
	HttpException,
	InternalServerErrorException,
	type Logger,
	NotFoundException,
} from "@nestjs/common";
import { readSqlState } from "../memos/sql-state.js";

/** 클라이언트 입력이 저장할 수 없는 값일 때(주소 형식 오류·바꿀 필드 없음·id 중복). `runDb`가 400으로 바꾼다 */
export class InvalidInputError extends Error {}

/** 도메인마다 다른 오류 코드. 응답은 항상 `{ error: <코드>, message? }` 모양이다 */
export interface DbErrorCodes {
	/** 400: 저장할 수 없는 값 */
	invalid: string;
	/** 409: 같은 값이 이미 있음(UNIQUE). 정하지 않으면 `conflict` */
	conflict?: string;
	/** 404: DB 함수가 "대상 없음"(P0002)으로 끝났을 때. 정하지 않으면 404로 바꾸지 않는다 */
	notFound?: string;
	/** 409: CHECK 제약·트리거가 "개수 초과" 같은 상태 때문에 거절했을 때(23514). 정하지 않으면 500 */
	checkViolation?: string;
}

/**
 * DB 작업을 실행하고 실패를 HTTP 오류로 바꾼다. 알 수 없는 오류는 로그에만 남기고 500으로 답한다(응답에 내부 정보를 싣지 않는다).
 * @description Postgres SQLSTATE: 22xxx(값 형식)·23502(NOT NULL)·23503(없는 참조) → 400, 23505(UNIQUE)·23514(CHECK, 도메인이 코드를 정했을 때) → 409,
 * P0002(대상 없음) → 404. 작업이 이미 던진 HttpException(예: 403)은 그대로 통과시킨다.
 */
export const runDb = async <T>(
	logger: Logger,
	label: string,
	codes: DbErrorCodes,
	work: () => Promise<T>,
): Promise<T> => {
	try {
		return await work();
	} catch (error) {
		if (error instanceof HttpException) {
			throw error;
		}

		if (error instanceof InvalidInputError) {
			throw new BadRequestException({
				error: codes.invalid,
				message: error.message,
			});
		}

		const sqlState = readSqlState(error);

		if (
			sqlState &&
			(sqlState.startsWith("22") ||
				sqlState === "23502" ||
				sqlState === "23503")
		) {
			throw new BadRequestException({
				error: codes.invalid,
				message: "저장할 수 없는 값이 들어 있습니다",
			});
		}

		if (sqlState === "23505") {
			throw new ConflictException({ error: codes.conflict ?? "conflict" });
		}

		if (sqlState === "23514" && codes.checkViolation) {
			throw new ConflictException({ error: codes.checkViolation });
		}

		if (sqlState === "P0002" && codes.notFound) {
			throw new NotFoundException({ error: codes.notFound });
		}

		logger.error(
			`${label} 실패: ${error instanceof Error ? error.message : error}`,
		);

		throw new InternalServerErrorException({ error: "internal_error" });
	}
};
