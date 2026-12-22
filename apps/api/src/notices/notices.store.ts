import { Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** 공지 한 행. PostgREST `select("*")`와 같은 모양(snake_case)이다 */
export interface NoticeRow {
	id: number;
	title_ko: string;
	title_en: string;
	body_ko: string;
	body_en: string;
	link_label_ko: string | null;
	link_label_en: string | null;
	link_target: string | null;
	starts_at: string | null;
	ends_at: string | null;
	created_at: string;
}

/** 확장 공지 조회. 공지는 모두에게 같은 내용이라 사용자 조건이 없다 */
@Injectable()
export class NoticesStore {
	constructor(private readonly prisma: PrismaService) {}

	/**
	 * 지금 노출 기간 안에 있는 공지 중 가장 최근 것 하나(`getLatestActiveNotice`). 없으면 null.
	 * @description 기간(`starts_at` 이상 `ends_at` 미만)은 DB 시각 기준이다. 같은 시각에 만든 공지는 id가 큰 쪽이 이긴다.
	 */
	async findLatestActive(): Promise<NoticeRow | null> {
		const rows = await this.prisma.$queryRaw<{ row: NoticeRow }[]>(Prisma.sql`
			select to_jsonb(n) as row from memo.notice n
			where (n.starts_at is null or n.starts_at <= now())
				and (n.ends_at is null or n.ends_at > now())
			order by n.created_at desc, n.id desc
			limit 1`);

		return rows[0]?.row ?? null;
	}
}
