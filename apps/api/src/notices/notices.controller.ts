import {
	Controller,
	Get,
	InternalServerErrorException,
	Logger,
} from "@nestjs/common";
import { ApiPublicController } from "../openapi/api-docs.js";
import { NoticesStore } from "./notices.store.js";

/**
 * 확장 공지. 로그인 없이 부른다(원본도 anon에게 SELECT만 열려 있었다).
 * @description 응답 `{ data: Notice | null }`(원본 maybeSingle), 실패 500 `{ error: "internal_error" }`.
 */
@ApiPublicController("Notices")
@Controller("notices")
export class NoticesController {
	private readonly logger = new Logger(NoticesController.name);

	constructor(private readonly noticesStore: NoticesStore) {}

	/** `getLatestActiveNotice`: 지금 노출 중인 가장 최근 공지. 없으면 `{ data: null }` */
	@Get("latest")
	async latest() {
		try {
			return { data: await this.noticesStore.findLatestActive() };
		} catch (error) {
			this.logger.error(
				`공지 조회 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({ error: "internal_error" });
		}
	}
}
