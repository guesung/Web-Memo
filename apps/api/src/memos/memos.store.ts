import { Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
	MemoCursor,
	MemoListQuery,
	MemoSortKey,
} from "./memo-list-query.js";

/** 목록 한 행. 클라이언트가 PostgREST `select("*, category(id, name, color)")`로 받던 행과 같은 모양(snake_case)이다 */
export type MemoRow = Record<string, unknown> & {
	id: number;
	category: { id: number; name: string; color: string | null } | null;
};

export interface MemoPage {
	data: MemoRow[];
	/** withCount가 false면 null */
	count: number | null;
}

/** 정렬 기준 → SQL 컬럼과 커서 값 타입. 쿼리 문자열이 SQL에 들어가지 않도록 허용 목록으로만 고른다 */
const SORT_COLUMNS: Record<
	MemoSortKey,
	{ column: Prisma.Sql; cast: Prisma.Sql }
> = {
	updated_at: {
		column: Prisma.raw("m.updated_at"),
		cast: Prisma.raw("timestamptz"),
	},
	created_at: {
		column: Prisma.raw("m.created_at"),
		cast: Prisma.raw("timestamptz"),
	},
	title: { column: Prisma.raw("m.title"), cast: Prisma.raw("text") },
};

/**
 * 페이지 경계 조건. 정렬 값이 같은 행은 id로 이어 읽는다.
 * @description 원본(PostgREST `.or()`)과 같은 의미다. 내림차순(날짜)은 정렬 값이 null인 행이 맨 뒤(nulls last)라
 * 값이 있는 커서 뒤에는 null 행이 모두 이어진다.
 */
const buildCursorCondition = (
	cursor: MemoCursor,
	sortBy: MemoSortKey,
): Prisma.Sql => {
	const { column, cast } = SORT_COLUMNS[sortBy];
	const isAscending = sortBy === "title";
	const operator = Prisma.raw(isAscending ? ">" : "<");

	if (cursor.kind === "value") {
		return Prisma.sql`${column} ${operator} ${cursor.value}::${cast}`;
	}

	if (cursor.value === null) {
		return Prisma.sql`(${column} is null and m.id < ${cursor.id}::bigint)`;
	}

	const value = Prisma.sql`${cursor.value}::${cast}`;
	const orNull = isAscending ? Prisma.empty : Prisma.sql` or ${column} is null`;

	return Prisma.sql`(${column} ${operator} ${value} or (${column} = ${value} and m.id ${operator} ${cursor.id}::bigint)${orNull})`;
};

/** 도메인의 url을 고르는 정규식. `www.`는 같은 도메인으로 잡고 `m.`·서브도메인은 잡지 않는다 */
const toDomainPattern = (domain: string) =>
	`^https?://(www\\.)?${domain.replace(/\./g, "\\.")}([/:?#]|$)`;

/**
 * 목록과 개수가 함께 쓰는 FROM·WHERE.
 * @description 첫 조건이 `user_id = 현재 사용자`다. api_server 역할은 RLS가 모든 행을 열어 두므로
 * 누구의 메모인지는 여기서만 걸러진다. 값은 전부 바인딩 파라미터다.
 */
export const buildMemoSource = (userId: string, query: MemoListQuery) => {
	const conditions: Prisma.Sql[] = [
		Prisma.sql`m.user_id = ${userId}::uuid`,
		Prisma.sql`m.deleted_at is null`,
	];

	if (query.cursor) {
		conditions.push(buildCursorCondition(query.cursor, query.sortBy));
	}

	if (query.isWish !== undefined) {
		conditions.push(Prisma.sql`m."isWish" = ${query.isWish}`);
	}

	if (query.isStar !== undefined) {
		conditions.push(Prisma.sql`m."isStar" = ${query.isStar}`);
	}

	if (query.isReading !== undefined) {
		conditions.push(Prisma.sql`m."isReading" = ${query.isReading}`);
	}

	if (query.category) {
		conditions.push(Prisma.sql`c.name = ${query.category}`);
	}

	if (query.searchQuery) {
		const pattern = `%${query.searchQuery}%`;

		conditions.push(
			Prisma.sql`(m.title ilike ${pattern} or m.memo ilike ${pattern} or m.impression ilike ${pattern} or m."actionItem" ilike ${pattern})`,
		);
	}

	if (query.domain) {
		conditions.push(Prisma.sql`m.url ~* ${toDomainPattern(query.domain)}`);
	}

	// 카테고리로 거를 때만 메모 없는 카테고리 행을 버리는 inner join(원본의 `category!inner`)
	const join = query.category
		? Prisma.sql`join memo.category c on c.id = m.category_id`
		: Prisma.sql`left join memo.category c on c.id = m.category_id`;

	return Prisma.sql`from memo.memo m ${join} where ${Prisma.join(conditions, " and ")}`;
};

/**
 * 내 메모 목록 조회. 쿼리는 한 번(카테고리는 join), 개수가 필요하면 하나 더 나간다.
 * @description 행은 DB가 `to_jsonb`로 만든다. PostgREST와 같은 직렬화라 id는 숫자, 시각은 마이크로초까지 담은
 * ISO 문자열이다 — 시각을 Date로 읽으면 마이크로초가 잘려 다음 페이지 커서가 같은 시각의 행을 건너뛴다.
 */
@Injectable()
export class MemosStore {
	constructor(private readonly prisma: PrismaService) {}

	async list(userId: string, query: MemoListQuery): Promise<MemoPage> {
		const source = buildMemoSource(userId, query);
		const { column } = SORT_COLUMNS[query.sortBy];
		const isAscending = query.sortBy === "title";
		const direction = Prisma.raw(isAscending ? "asc" : "desc nulls last");
		const idDirection = Prisma.raw(isAscending ? "asc" : "desc");

		const [rows, counts] = await Promise.all([
			this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
				select to_jsonb(m) || jsonb_build_object(
					'category',
					case when c.id is null then null
						else jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color) end
				) as row
				${source}
				order by ${column} ${direction}, m.id ${idDirection}
				limit ${query.limit}`),
			query.withCount
				? this.prisma.$queryRaw<{ count: number }[]>(
						Prisma.sql`select count(*)::int as count ${source}`,
					)
				: null,
		]);

		return {
			data: rows.map(({ row }) => row),
			count: counts ? (counts[0]?.count ?? 0) : null,
		};
	}
}
