import { Injectable } from "@nestjs/common";
import { InvalidInputError } from "../common/db-errors.js";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { UpdateNotificationScheduleDto } from "./notification-write.dto.js";

/** 알림 시각 한 건. 앱이 읽는 열만 담는다(`select("id, notifyTime, isEnabled")`와 같은 모양, 시각은 `HH:MM:SS`) */
export interface NotificationScheduleRow {
	id: number;
	notifyTime: string;
	isEnabled: boolean;
}

/**
 * 내 알림 시각(최대 5개, 같은 시각 중복 불가). 모든 쿼리가 `user_id = 현재 사용자`를 조건으로 가진다.
 * @description api_server 역할은 RLS가 모든 행을 열어 두므로 누구의 것인지는 여기서만 걸러진다.
 * 개수 제한은 DB 트리거(`enforce_notification_schedule_limit`)가 사용자 단위 잠금과 함께 지킨다 — 초과하면 23514, 같은 시각은 23505.
 */
@Injectable()
export class NotificationSchedulesStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 내 알림 시각을 시각 오름차순으로 */
	async list(userId: string): Promise<NotificationScheduleRow[]> {
		const rows = await this.prisma.$queryRaw<
			{ row: NotificationScheduleRow }[]
		>(Prisma.sql`
			select jsonb_build_object('id', s.id, 'notifyTime', s."notifyTime", 'isEnabled', s."isEnabled") as row
			from memo.notification_schedule s
			where s.user_id = ${userId}::uuid
			order by s."notifyTime" asc, s.id asc`);

		return rows.map(({ row }) => row);
	}

	/** 알림 시각을 추가한다(켜진 상태로). 같은 시각이 있으면 23505, 5개를 넘기면 23514 */
	async insert(userId: string, notifyTime: string): Promise<void> {
		await this.prisma.$executeRaw(Prisma.sql`
			insert into memo.notification_schedule (user_id, "notifyTime")
			values (${userId}::uuid, ${notifyTime}::time)`);
	}

	/**
	 * 내 알림 시각의 시각·켜짐 여부를 바꾼다. 보낸 필드만 바꾸고, 없거나 남의 것이면 아무것도 하지 않는다(원본 RLS와 같음).
	 * 바꿀 필드가 없으면 InvalidInputError. 다른 알림과 같은 시각으로 바꾸면 23505.
	 */
	async update(
		userId: string,
		id: number,
		changes: UpdateNotificationScheduleDto,
	): Promise<void> {
		const assignments: Prisma.Sql[] = [];

		if (changes.notifyTime !== undefined) {
			assignments.push(Prisma.sql`"notifyTime" = ${changes.notifyTime}::time`);
		}

		if (changes.isEnabled !== undefined) {
			assignments.push(Prisma.sql`"isEnabled" = ${changes.isEnabled}`);
		}

		if (assignments.length === 0) {
			throw new InvalidInputError("바꿀 필드가 없습니다");
		}

		await this.prisma.$executeRaw(Prisma.sql`
			update memo.notification_schedule
			set ${Prisma.join(assignments, ", ")}
			where id = ${String(id)}::bigint and user_id = ${userId}::uuid`);
	}

	/** 내 알림 시각을 지운다. 없거나 남의 것이면 아무것도 하지 않는다 */
	async remove(userId: string, id: number): Promise<void> {
		await this.prisma.$executeRaw(Prisma.sql`
			delete from memo.notification_schedule
			where id = ${String(id)}::bigint and user_id = ${userId}::uuid`);
	}
}
