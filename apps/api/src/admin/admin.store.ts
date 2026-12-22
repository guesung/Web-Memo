import { ForbiddenException, Injectable } from "@nestjs/common";
import { readSqlMessage, readSqlState } from "../memos/sql-state.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** 원본 관리자 RPC가 관리자가 아닌 호출자에게 던지는 문구(`raise exception`, SQLSTATE P0001) */
const ADMIN_REQUIRED_MESSAGE = "Unauthorized: Admin access required";

/**
 * 관리자 판정과 관리자 RPC 호출. DB의 `*_for_user` 함수를 부르고 결과(jsonb)를 그대로 돌려준다.
 * @description 원본 RPC는 `auth.uid()`로 사용자를 정하고 `memo.profiles.role = 'admin'`으로 관리자를 판정해 api_server 접속에서는 쓸 수 없다.
 * 짝 함수가 같은 원본 함수를 그 사용자로 실행하므로(마이그레이션 20261222190000) 원본의 관리자 검사도 그대로 한 번 더 돈다.
 */
@Injectable()
export class AdminStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 이 사용자가 관리자인가. 기준은 원본 RPC와 같은 `memo.profiles`의 `role = 'admin'`이다 */
	async isAdmin(userId: string): Promise<boolean> {
		const rows = await this.prisma.$queryRaw<{ result: boolean }[]>`
			select memo.is_admin_for_user(${userId}::uuid) as result`;

		return rows[0]?.result === true;
	}
}

/** 원본 RPC가 관리자 아님으로 거절한 오류인가(가드를 통과한 뒤 권한이 회수된 경우 등) */
export const toForbiddenIfNotAdmin = (error: unknown): never => {
	if (
		readSqlState(error) === "P0001" &&
		readSqlMessage(error) === ADMIN_REQUIRED_MESSAGE
	) {
		throw new ForbiddenException({ error: "forbidden" });
	}

	throw error;
};
