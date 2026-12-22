import { Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** 알림 설정에서 앱이 읽는 부분(`select("timezone")`과 같은 모양) */
export interface NotificationSettingRow {
	timezone: string;
}

/**
 * 내 알림 설정(기기 시간대). 모든 쿼리가 `user_id = 현재 사용자`를 조건으로 가진다.
 * @description api_server 역할은 RLS가 모든 행을 열어 두므로 누구의 설정인지는 여기서만 걸러진다.
 */
@Injectable()
export class NotificationSettingsStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 저장된 시간대. 행이 없으면 null(원본 maybeSingle) */
	async find(userId: string): Promise<NotificationSettingRow | null> {
		const rows = await this.prisma.$queryRaw<
			{ row: NotificationSettingRow }[]
		>(Prisma.sql`
			select jsonb_build_object('timezone', s.timezone) as row
			from memo.notification_setting s
			where s.user_id = ${userId}::uuid`);

		return rows[0]?.row ?? null;
	}

	/**
	 * 시간대를 저장한다. 행이 없으면 시간대만 담아 만들고(나머지 열은 DB 기본값) 있으면 시간대와 갱신 시각만 바꾼다.
	 * @description 갱신 시각은 클라이언트 시계가 아니라 DB 시각이다. 같은 값을 다시 보내도 결과가 같다.
	 */
	async upsertTimezone(userId: string, timezone: string): Promise<void> {
		await this.prisma.$executeRaw(Prisma.sql`
			insert into memo.notification_setting (user_id, timezone, updated_at)
			values (${userId}::uuid, ${timezone.replaceAll("\u0000", "")}, now())
			on conflict (user_id) do update
				set timezone = excluded.timezone, updated_at = excluded.updated_at`);
	}
}
