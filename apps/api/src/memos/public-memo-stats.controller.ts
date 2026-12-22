import {
	Controller,
	Get,
	InternalServerErrorException,
	Logger,
} from "@nestjs/common";
import { ApiPublicController } from "../openapi/api-docs.js";
import { MemosStore } from "./memos.store.js";

/**
 * 소개 화면의 공개 통계. 로그인 없이 부르며 전체 메모 수 하나만 돌려준다.
 */
@ApiPublicController("Memos")
@Controller("public")
export class PublicMemoStatsController {
	private readonly logger = new Logger(PublicMemoStatsController.name);

	constructor(private readonly memosStore: MemosStore) {}

	/** 전체 메모 수(RPC `get_memo_count`와 같은 값). 응답 `{ data: number }`, 실패 500 `{ error: "internal_error" }` */
	@Get("memo-count")
	async memoCount() {
		try {
			return { data: await this.memosStore.countAll() };
		} catch (error) {
			this.logger.error(
				`전체 메모 수 조회 실패: ${error instanceof Error ? error.message : error}`,
			);

			throw new InternalServerErrorException({ error: "internal_error" });
		}
	}
}
