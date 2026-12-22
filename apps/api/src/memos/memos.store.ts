import { Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
	MemoCursor,
	MemoListQuery,
	MemoSortKey,
} from "./memo-list-query.js";
import type {
	MemoCandidatesQuery,
	MemoDomainsQuery,
} from "./memo-read-query.js";
import type {
	CreateMemoDto,
	UpdateMemoDto,
	UpsertMemoDto,
} from "./memo-write.dto.js";
import {
	columnList,
	INSERT_COLUMNS,
	InvalidMemoError,
	idList,
	pageKeyOf,
	quoteColumn,
	toPayload,
	UPDATE_COLUMNS,
	UPSERT_COLUMNS,
} from "./memo-write-payload.js";
import {
	getDomainFromUrl,
	getLegacyUrlPrefixPattern,
	getPageKey,
	getPathKey,
	toLikePrefixPattern,
} from "./page-key.js";

/** 목록 한 행. 클라이언트가 PostgREST `select("*, category(id, name, color)")`로 받던 행과 같은 모양(snake_case)이다 */
export type MemoRow = Record<string, unknown> & {
	id: number;
	category: { id: number; name: string; color: string | null } | null;
};

/** 과거 메모 판정 후보 한 건. 본문은 읽지 않는다 */
export interface MemoCandidate {
	id: number;
	title: string;
	url: string;
	favIconUrl: string | null;
	updated_at: string | null;
}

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

/** 한 행을 PostgREST `select("*, category(id, name, color)")`와 같은 JSON으로 만드는 select 절. 메모는 `m`, 카테고리는 `c` */
const ROW_WITH_CATEGORY = Prisma.raw(`to_jsonb(m) || jsonb_build_object(
	'category',
	case when c.id is null then null
		else jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color) end
) as row`);

const LEFT_JOIN_CATEGORY = Prisma.raw(
	"from memo.memo m left join memo.category c on c.id = m.category_id",
);

/** 원본 `getMemoByUrl`·`getMemosBySamePath`의 정렬: 최근 수정 순(문자열 비교, null은 뒤), 같으면 id 큰 순 */
const byUpdatedAtDesc = (first: MemoRow, second: MemoRow) => {
	const dateDifference = String(second.updated_at ?? "").localeCompare(
		String(first.updated_at ?? ""),
	);

	return dateDifference || second.id - first.id;
};

/** 공개 통계(전체 메모 수)는 전체 테이블을 세므로 한 번 센 값을 이만큼 재사용한다 */
const PUBLIC_COUNT_TTL_MS = 60_000;

/** 목록 전체 조회(`getMemos`)가 돌려주는 최대 행 수. 원본이 1000건씩 2번 읽은 결과와 같다 */
const ALL_MEMOS_LIMIT = 2000;

/** 휴지통 조회가 돌려주는 최대 행 수 */
const TRASH_LIMIT = 1000;

/** 도메인 목록을 만들 때 읽는 최근 메모 수. 원본이 1000건씩 최대 5번 읽은 결과와 같다 */
const DOMAIN_SOURCE_LIMIT = 5000;

/**
 * 내 메모 목록 조회. 쿼리는 한 번(카테고리는 join), 개수가 필요하면 하나 더 나간다.
 * @description 행은 DB가 `to_jsonb`로 만든다. PostgREST와 같은 직렬화라 id는 숫자, 시각은 마이크로초까지 담은
 * ISO 문자열이다 — 시각을 Date로 읽으면 마이크로초가 잘려 다음 페이지 커서가 같은 시각의 행을 건너뛴다.
 */
@Injectable()
export class MemosStore {
	private publicCount: { value: number; expiresAt: number } | null = null;

	constructor(private readonly prisma: PrismaService) {}

	async list(userId: string, query: MemoListQuery): Promise<MemoPage> {
		const source = buildMemoSource(userId, query);
		const { column } = SORT_COLUMNS[query.sortBy];
		const isAscending = query.sortBy === "title";
		const direction = Prisma.raw(isAscending ? "asc" : "desc nulls last");
		const idDirection = Prisma.raw(isAscending ? "asc" : "desc");

		const [rows, counts] = await Promise.all([
			this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
				select ${ROW_WITH_CATEGORY}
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

	/** 내 삭제되지 않은 메모 개수 */
	async countMine(userId: string): Promise<number> {
		const rows = await this.prisma.$queryRaw<{ count: number }[]>(Prisma.sql`
			select count(*)::int as count from memo.memo m
			where m.user_id = ${userId}::uuid and m.deleted_at is null`);

		return rows[0]?.count ?? 0;
	}

	/**
	 * 같은 페이지의 메모를 최근 수정 순으로 모두 돌려준다(`getMemoByUrl`).
	 * @description 키가 비어 있는 옛 행은 원본 URL 접두로 먼저 좁히고, 읽은 뒤 page_key(비었으면 URL에서 계산)를 다시 비교한다.
	 */
	async findByUrl(userId: string, url: string): Promise<MemoRow[]> {
		const pageKey = getPageKey(url);
		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			select ${ROW_WITH_CATEGORY} ${LEFT_JOIN_CATEGORY}
			where m.user_id = ${userId}::uuid and m.deleted_at is null
				and m.page_key in (${pageKey}, '')
				and m.url like ${getLegacyUrlPrefixPattern(pageKey)}
			order by m.id asc`);

		return rows
			.map(({ row }) => row)
			.filter((memo) => {
				try {
					return (
						(String(memo.page_key ?? "") || getPageKey(String(memo.url))) ===
						pageKey
					);
				} catch {
					return false;
				}
			})
			.sort(byUpdatedAtDesc);
	}

	/**
	 * 쿼리만 다른 주소까지 포함해 같은 경로의 메모를 최근 수정 순으로 모두 돌려준다(`getMemosBySamePath`).
	 * @description page_key가 경로로 시작하는 행과, 키가 비어 원본 URL이 경로로 시작하는 옛 행을 읽고 경로 키를 다시 비교한다.
	 */
	async findBySamePath(userId: string, url: string): Promise<MemoRow[]> {
		const pathKey = getPathKey(url);
		const pattern = toLikePrefixPattern(pathKey);
		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			select ${ROW_WITH_CATEGORY} ${LEFT_JOIN_CATEGORY}
			where m.user_id = ${userId}::uuid and m.deleted_at is null
				and (m.page_key like ${pattern} or (m.page_key = '' and m.url like ${pattern}))
			order by m.id asc`);

		return rows
			.map(({ row }) => row)
			.filter((memo) => {
				try {
					return (
						getPathKey(String(memo.page_key ?? "") || String(memo.url)) ===
						pathKey
					);
				} catch {
					return false;
				}
			})
			.sort(byUpdatedAtDesc);
	}

	/** 메모 한 건을 id로(삭제되지 않은 것만). 원본처럼 배열이며, 없거나 남의 메모면 빈 배열이다 */
	async findById(userId: string, id: number): Promise<MemoRow[]> {
		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			select ${ROW_WITH_CATEGORY} ${LEFT_JOIN_CATEGORY}
			where m.user_id = ${userId}::uuid and m.deleted_at is null and m.id = ${String(id)}::bigint`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 삭제되지 않은 메모를 최근 수정 순으로 최대 2000건(`getMemos`).
	 * @description 원본은 PostgREST의 1000행 상한 때문에 4구간을 읽고 앞 2구간만 이었다. 여기서는 한 번에 2000건을 읽는다.
	 * 정렬은 원본과 같은 `updated_at desc`(null이 앞)이고 같은 시각은 id로 고정한다.
	 */
	async findAll(userId: string): Promise<MemoRow[]> {
		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			select ${ROW_WITH_CATEGORY} ${LEFT_JOIN_CATEGORY}
			where m.user_id = ${userId}::uuid and m.deleted_at is null
			order by m.updated_at desc, m.id desc
			limit ${ALL_MEMOS_LIMIT}`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 삭제되지 않은 메모 url의 도메인 목록을 중복 없이 이름순으로(`getMemoDomains`).
	 * @description 최근 수정 순 5000건에서 만든다. 그보다 오래된 메모의 도메인은 빠진다(원본과 같다).
	 */
	async listDomains(
		userId: string,
		filters: MemoDomainsQuery,
	): Promise<string[]> {
		const source = buildMemoSource(userId, {
			...filters,
			limit: DOMAIN_SOURCE_LIMIT,
			sortBy: "updated_at",
			withCount: false,
		});
		const rows = await this.prisma.$queryRaw<{ url: string }[]>(Prisma.sql`
			select m.url ${source}
			order by m.updated_at desc nulls last, m.id desc
			limit ${DOMAIN_SOURCE_LIMIT}`);
		const domains = new Set<string>();

		for (const { url } of rows) {
			const domain = getDomainFromUrl(url);

			if (domain) {
				domains.add(domain);
			}
		}

		return Array.from(domains).sort((first, second) =>
			first.localeCompare(second),
		);
	}

	/** 과거 메모 판정 후보: 제목·URL만 읽어 최근 수정 순으로 한 페이지(`getMemoPage`). 수정 시각이 없는 메모는 뒤로 보낸다 */
	async listCandidates(
		userId: string,
		query: MemoCandidatesQuery,
	): Promise<MemoCandidate[]> {
		const urlFilter = query.urlPattern
			? Prisma.sql`and m.url ilike ${query.urlPattern}`
			: Prisma.empty;
		const rows = await this.prisma.$queryRaw<{ row: MemoCandidate }[]>(
			Prisma.sql`
			select jsonb_build_object('id', m.id, 'title', m.title, 'url', m.url,
				'favIconUrl', m."favIconUrl", 'updated_at', m.updated_at) as row
			from memo.memo m
			where m.user_id = ${userId}::uuid and m.deleted_at is null ${urlFilter}
			order by m.updated_at desc nulls last, m.id desc
			offset ${query.offset} limit ${query.limit}`,
		);

		return rows.map(({ row }) => row);
	}

	/** 전체 사용자의 메모 수(비로그인 소개 화면용). DB 함수 `memo.get_memo_count()`를 부르며 값은 잠깐 기억한다 */
	async countAll(now = Date.now()): Promise<number> {
		if (this.publicCount && this.publicCount.expiresAt > now) {
			return this.publicCount.value;
		}

		const rows = await this.prisma.$queryRaw<{ count: number | bigint }[]>(
			Prisma.sql`select memo.get_memo_count() as count`,
		);
		const value = Number(rows[0]?.count ?? 0);

		this.publicCount = { value, expiresAt: now + PUBLIC_COUNT_TTL_MS };

		return value;
	}

	/**
	 * 새 메모를 저장하고 저장된 행을 돌려준다(`insertMemo`). 소유자는 항상 현재 사용자다.
	 * @description page_key는 url에서 서버가 계산한다. updated_at 같은 DB가 채우는 값은 트리거·기본값에 맡긴다.
	 * url이 주소 형식이 아니면 InvalidMemoError.
	 */
	async insert(userId: string, memo: CreateMemoDto): Promise<MemoRow[]> {
		const payload = toPayload(memo, INSERT_COLUMNS);

		payload.user_id = userId;
		payload.page_key = pageKeyOf(memo.url);

		const columns = columnList(Object.keys(payload));
		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			insert into memo.memo as t (${columns})
			select ${columns} from jsonb_populate_record(null::memo.memo, ${JSON.stringify(payload)}::jsonb)
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 메모 여러 개를 id 기준으로 저장한다(`upsertMemos`). id가 없는 행은 새로 만들고, 있는 행은 내 것일 때만 덮어쓴다.
	 * @description 한 문장이라 전부 저장되거나 전부 안 된다. 다른 사용자의 id는 `on conflict ... where user_id` 때문에 건너뛰어
	 * 결과에 나오지 않는다(원본 RLS처럼 영향 0행). 같은 id가 두 번 있거나 id가 있는 행과 없는 행이 섞이면 InvalidMemoError.
	 */
	async upsert(userId: string, memos: UpsertMemoDto[]): Promise<MemoRow[]> {
		if (memos.length === 0) {
			return [];
		}

		const ids = memos.flatMap((memo) =>
			memo.id === undefined ? [] : [memo.id],
		);

		// 한 문장으로 저장하므로 열 목록이 같다. id가 있는 행과 없는 행이 섞이면 없는 쪽이 id를 NULL로 넣게 된다
		if (ids.length !== 0 && ids.length !== memos.length) {
			throw new InvalidMemoError(
				"id가 있는 메모와 없는 메모를 함께 저장할 수 없습니다",
			);
		}

		if (new Set(ids).size !== ids.length) {
			throw new InvalidMemoError("같은 id의 메모가 여러 번 들어 있습니다");
		}

		const payloads = memos.map((memo) => {
			const payload = toPayload(
				{ ...memo, category_id: memo.category?.id ?? memo.category_id },
				UPSERT_COLUMNS,
			);

			payload.user_id = userId;

			return payload;
		});
		const columns = Array.from(new Set(payloads.flatMap(Object.keys)));
		const updatable = columns.filter(
			(column) => column !== "id" && column !== "user_id",
		);
		// 갱신할 열이 없으면(id만 보낸 경우) 값을 바꾸지 않는 대입으로 문법만 맞춘다
		const assignments = updatable.length
			? Prisma.join(
					updatable.map(
						(column) =>
							Prisma.sql`${quoteColumn(column)} = excluded.${quoteColumn(column)}`,
					),
					", ",
				)
			: Prisma.sql`id = t.id`;
		const columnSql = columnList(columns);
		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			insert into memo.memo as t (${columnSql})
			select ${columnSql} from jsonb_populate_recordset(null::memo.memo, ${JSON.stringify(payloads)}::jsonb)
			on conflict (id) do update set ${assignments}
			where t.user_id = ${userId}::uuid
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 내 메모 한 건의 필드를 바꾸고 바뀐 행을 돌려준다(`updateMemo`). 없거나 남의 메모면 빈 배열이다.
	 * @description 삭제된 메모도 id로 바꿀 수 있다(원본과 같다). 바꿀 필드가 하나도 없으면 InvalidMemoError.
	 */
	async update(
		userId: string,
		id: number,
		changes: UpdateMemoDto,
	): Promise<MemoRow[]> {
		const payload = toPayload(changes, UPDATE_COLUMNS);
		const columns = Object.keys(payload);

		if (columns.length === 0) {
			throw new InvalidMemoError("바꿀 필드가 없습니다");
		}

		const assignments = Prisma.join(
			columns.map(
				(column) =>
					Prisma.sql`${quoteColumn(column)} = r.${quoteColumn(column)}`,
			),
			", ",
		);
		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			update memo.memo as t set ${assignments}
			from jsonb_populate_record(null::memo.memo, ${JSON.stringify(payload)}::jsonb) r
			where t.id = ${String(id)}::bigint and t.user_id = ${userId}::uuid
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/** 내 메모를 휴지통으로 보낸다(`deleteMemo`·`deleteMemos`). 행은 지우지 않고 `deleted_at`만 찍으며 바뀐 행을 돌려준다 */
	async softDelete(userId: string, ids: number[]): Promise<MemoRow[]> {
		if (ids.length === 0) {
			return [];
		}

		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			update memo.memo as t set deleted_at = now()
			where t.user_id = ${userId}::uuid and t.id in (${idList(ids)})
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 휴지통의 내 메모를 최근에 버린 순으로(`getDeletedMemos`). 최대 1000건이다(원본은 PostgREST의 행 수 상한이 같은 효과였다).
	 * @description 삭제된 행을 읽는 경로는 여기 하나뿐이다.
	 */
	async listTrash(userId: string): Promise<MemoRow[]> {
		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			select ${ROW_WITH_CATEGORY} ${LEFT_JOIN_CATEGORY}
			where m.user_id = ${userId}::uuid and m.deleted_at is not null
			order by m.deleted_at desc
			limit ${TRASH_LIMIT}`);

		return rows.map(({ row }) => row);
	}

	/** 휴지통의 내 메모를 되살리고 바뀐 행을 돌려준다(`restoreMemos`) */
	async restore(userId: string, ids: number[]): Promise<MemoRow[]> {
		if (ids.length === 0) {
			return [];
		}

		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			update memo.memo as t set deleted_at = null
			where t.user_id = ${userId}::uuid and t.id in (${idList(ids)})
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 휴지통의 내 메모를 완전히 지우고 지운 행을 돌려준다(`deleteMemosPermanently`). 되돌릴 수 없다.
	 * @description 실수로 살아 있는 메모를 지우지 않도록 `deleted_at`이 찍힌 행으로 한 번 더 좁힌다. DB 쪽 DELETE 정책도 같은 조건이다.
	 */
	async deletePermanently(userId: string, ids: number[]): Promise<MemoRow[]> {
		if (ids.length === 0) {
			return [];
		}

		const rows = await this.prisma.$queryRaw<{ row: MemoRow }[]>(Prisma.sql`
			delete from memo.memo as t
			where t.user_id = ${userId}::uuid and t.deleted_at is not null and t.id in (${idList(ids)})
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}
}
