import { Injectable } from "@nestjs/common";
import { InvalidInputError } from "../common/db-errors.js";
import { Prisma } from "../generated/prisma/client.js";
import {
	columnList,
	quoteColumn,
	toPayload,
} from "../memos/memo-write-payload.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { UpsertSettingDto } from "./setting-write.dto.js";

/** 메모 설정 한 행. PostgREST `select("*")`와 같은 모양(snake_case)이다 */
export interface SettingRow {
	id: number;
	user_id: string | null;
	show_impression: boolean;
	show_action_item: boolean;
	truncate_memo_content: boolean;
	show_summary: boolean;
	show_ai_chat: boolean;
	weekly_report_enabled: boolean;
	weekly_report_email: string | null;
}

/** 클라이언트가 바꿀 수 있는 열. user_id는 토큰의 사용자, id는 DB가 정한다 */
const WRITABLE_COLUMNS = [
	"show_impression",
	"show_action_item",
	"truncate_memo_content",
	"show_summary",
	"show_ai_chat",
	"weekly_report_enabled",
	"weekly_report_email",
] as const;

/**
 * 내 메모 설정 조회와 저장. 모든 쿼리가 `user_id = 현재 사용자`를 조건으로 가진다.
 * @description api_server 역할은 RLS가 모든 행을 열어 두므로 누구의 설정인지는 여기서만 걸러진다.
 */
@Injectable()
export class SettingsStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 내 설정(`getSetting`). 아직 저장한 적이 없으면 null(원본 maybeSingle) */
	async find(userId: string): Promise<SettingRow | null> {
		const rows = await this.prisma.$queryRaw<{ row: SettingRow }[]>(Prisma.sql`
			select to_jsonb(s) as row from memo.setting s
			where s.user_id = ${userId}::uuid`);

		return rows[0]?.row ?? null;
	}

	/**
	 * 설정을 저장하고 저장된 행을 돌려준다(`upsertSetting`). 행이 없으면 만들고(보내지 않은 필드는 DB 기본값), 있으면 보낸 필드만 덮어쓴다.
	 * @description 한 문장이라 동시에 처음 저장해도 한 행만 남는다(user_id UNIQUE). 보낸 필드가 하나도 없으면 InvalidInputError.
	 */
	async upsert(userId: string, changes: UpsertSettingDto): Promise<SettingRow> {
		const payload = toPayload(changes, WRITABLE_COLUMNS);
		const changed = Object.keys(payload);

		if (changed.length === 0) {
			throw new InvalidInputError("바꿀 설정이 없습니다");
		}

		payload.user_id = userId;

		const columns = columnList(Object.keys(payload));
		const assignments = Prisma.join(
			changed.map(
				(column) =>
					Prisma.sql`${quoteColumn(column)} = excluded.${quoteColumn(column)}`,
			),
			", ",
		);
		const rows = await this.prisma.$queryRaw<{ row: SettingRow }[]>(Prisma.sql`
			insert into memo.setting as t (${columns})
			select ${columns} from jsonb_populate_record(null::memo.setting, ${JSON.stringify(payload)}::jsonb)
			on conflict (user_id) do update set ${assignments}
			returning to_jsonb(t) as row`);

		return rows[0].row;
	}
}
