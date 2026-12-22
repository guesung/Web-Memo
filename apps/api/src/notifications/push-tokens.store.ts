import { Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

const stripNul = (value: string) => value.replaceAll("\u0000", "");

/**
 * 내 기기의 Expo 푸시 토큰. 토큰은 전체에서 유일하고(UNIQUE), 쓰기는 모두 `user_id = 현재 사용자`로 좁힌다.
 * @description api_server 역할은 RLS가 모든 행을 열어 두므로 누구의 토큰인지는 여기서만 걸러진다.
 */
@Injectable()
export class PushTokensStore {
	constructor(private readonly prisma: PrismaService) {}

	/**
	 * 토큰을 저장한다(`registerPushToken`). 없으면 만들고, 내 것이면 플랫폼과 갱신 시각만 바꾼다.
	 * @returns 저장했으면 true. 이미 **다른 사용자**의 토큰이면 건드리지 않고 false(원본 RLS도 이 경우를 거절했다).
	 * 그 사용자가 로그아웃에서 토큰을 지우면(`remove`) 다시 등록할 수 있다.
	 */
	async upsert(
		userId: string,
		token: string,
		platform: string,
	): Promise<boolean> {
		const rows = await this.prisma.$queryRaw<{ id: number }[]>(Prisma.sql`
			insert into memo.push_token as t (user_id, token, platform, updated_at)
			values (${userId}::uuid, ${stripNul(token)}, ${stripNul(platform)}, now())
			on conflict (token) do update
				set platform = excluded.platform, updated_at = excluded.updated_at
				where t.user_id = ${userId}::uuid
			returning t.id`);

		return rows.length > 0;
	}

	/** 내 토큰을 지운다(`removePushToken`). 없거나 남의 토큰이면 아무것도 하지 않는다. 지웠으면 true */
	async remove(userId: string, token: string): Promise<boolean> {
		const rows = await this.prisma.$queryRaw<{ id: number }[]>(Prisma.sql`
			delete from memo.push_token t
			where t.token = ${stripNul(token)} and t.user_id = ${userId}::uuid
			returning t.id`);

		return rows.length > 0;
	}
}
