import {
	type ArgumentsHost,
	BadRequestException,
	Catch,
	type ExceptionFilter,
} from "@nestjs/common";
import type { Response } from "express";

/**
 * 본문 검증(ValidationPipe) 실패를 다른 오류와 같은 `{ error, message }` 모양으로 바꾼다.
 * @description Nest 기본은 `{ statusCode, message: string[], error: "Bad Request" }`라 클라이언트가 `error` 코드로 분기할 수 없다.
 * 이미 `{ error }`를 가진 400(직접 던진 것)은 그대로 둔다.
 */
@Catch(BadRequestException)
export class InvalidBodyFilter implements ExceptionFilter {
	catch(exception: BadRequestException, host: ArgumentsHost) {
		const body = exception.getResponse();
		const response = host.switchToHttp().getResponse<Response>();

		if (typeof body === "object" && body !== null && "message" in body) {
			const { message } = body as { message: string | string[] };

			if (Array.isArray(message)) {
				response
					.status(400)
					.json({ error: "invalid_body", message: message.join("; ") });

				return;
			}
		}

		response
			.status(400)
			.json(
				typeof body === "object" && body !== null
					? body
					: { error: "bad_request", message: String(body) },
			);
	}
}
