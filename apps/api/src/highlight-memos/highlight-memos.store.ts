import { Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** `create_memo_from_highlight`의 결과. 이미 만든 메모가 있으면 `created: false`로 그 메모를 돌려준다 */
export interface CreateHighlightMemoResult {
	memo_id: number;
	highlight_id: number;
	created: boolean;
	deleted_at: string | null;
}

/** 하이라이트와 메모의 연결 한 건. `highlight_memo_source` 행에 연결된 메모(휴지통 포함)의 일부를 붙인다 */
export interface HighlightMemoLink {
	memo_id: number;
	highlight_id: number | null;
	user_id: string;
	exact_text: string;
	url: string;
	prefix_text: string | null;
	suffix_text: string | null;
	text_position_start: number | null;
	color: string;
	memo: { id: number; memo: string; deleted_at: string | null } | null;
}

/** 연결 조회가 걸 수 있는 열. 열 이름이 SQL로 들어가므로 이 목록의 고정 SQL만 쓴다 */
type LinkColumn = "highlight_id" | "memo_id";

/**
 * 하이라이트로 만든 메모와 그 연결. 모든 쿼리가 현재 사용자로 좁힌다.
 * @description api_server 역할은 RLS가 모든 행을 열어 두므로 누구의 연결인지는 여기서만 걸러진다.
 */
@Injectable()
export class HighlightMemosStore {
	constructor(private readonly prisma: PrismaService) {}

	/**
	 * 내 하이라이트에서 메모를 만든다(`HighlightMemoService.create`). 이미 만든 메모가 있으면 새로 만들지 않고 그 메모를 돌려준다.
	 * @description 원본 RPC `create_memo_from_highlight`는 `auth.uid()`로 사용자를 정해 api_server 접속에서는 쓸 수 없다. 사용자를 인자로 받는
	 * 짝 함수 `memo.create_memo_from_highlight_for_user`가 같은 일을 한 트랜잭션에서 한다(메모와 연결을 함께 만들거나 둘 다 만들지 않는다).
	 * 실패 SQLSTATE: 22023(메모가 비어 있음) · P0002(내 하이라이트가 아님).
	 */
	async create(
		userId: string,
		highlightId: number,
		memo: string,
	): Promise<CreateHighlightMemoResult> {
		const rows = await this.prisma.$queryRaw<
			{ result: CreateHighlightMemoResult }[]
		>(Prisma.sql`
			select memo.create_memo_from_highlight_for_user(
				${userId}::uuid, ${String(highlightId)}::bigint, ${memo.replaceAll("\u0000", "")}
			) as result`);

		return rows[0].result;
	}

	/** 하이라이트 id들에 연결된 메모(`getByHighlightIds`) */
	findByHighlightIds(userId: string, ids: number[]) {
		return this.findLinks(userId, "highlight_id", ids);
	}

	/** 메모 id들에 연결된 하이라이트 인용문(`getByMemoIds`) */
	findByMemoIds(userId: string, ids: number[]) {
		return this.findLinks(userId, "memo_id", ids);
	}

	/**
	 * 연결을 메모 id 순으로. 메모는 같은 사용자의 것일 때만 붙인다(아니면 `memo: null`).
	 * @description 원본 `select("*, memo:memo_id(id,memo,deleted_at)")`와 같은 모양이다.
	 */
	private async findLinks(
		userId: string,
		column: LinkColumn,
		ids: number[],
	): Promise<HighlightMemoLink[]> {
		const uniqueIds = Array.from(new Set(ids)).map(String);

		if (uniqueIds.length === 0) {
			return [];
		}

		const condition =
			column === "highlight_id"
				? Prisma.sql`s.highlight_id = any(${uniqueIds}::bigint[])`
				: Prisma.sql`s.memo_id = any(${uniqueIds}::bigint[])`;
		const rows = await this.prisma.$queryRaw<
			{ row: HighlightMemoLink }[]
		>(Prisma.sql`
			select to_jsonb(s) || jsonb_build_object(
				'memo',
				case when m.id is null then null
					else jsonb_build_object('id', m.id, 'memo', m.memo, 'deleted_at', m.deleted_at) end
			) as row
			from memo.highlight_memo_source s
			left join memo.memo m on m.id = s.memo_id and m.user_id = s.user_id
			where s.user_id = ${userId}::uuid and ${condition}
			order by s.memo_id`);

		return rows.map(({ row }) => row);
	}
}
