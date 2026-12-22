import { Injectable } from "@nestjs/common";
import { InvalidInputError } from "../common/db-errors.js";
import { pageKeyOf } from "../common/page-key.js";
import { Prisma } from "../generated/prisma/client.js";
import { quoteColumn, toPayload } from "../memos/memo-write-payload.js";
import { getLegacyUrlPrefixPattern, getPageKey } from "../memos/page-key.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { HighlightListQuery } from "./highlight-list-query.js";
import type {
	CreateHighlightDto,
	UpdateHighlightDto,
} from "./highlight-write.dto.js";

/** 하이라이트 한 행. PostgREST `select("*")`와 같은 모양(snake_case, 파비콘 열만 `favIconUrl`)이다 */
export interface HighlightRow {
	id: number;
	user_id: string;
	url: string;
	title: string | null;
	favIconUrl: string | null;
	exact_text: string;
	prefix_text: string | null;
	suffix_text: string | null;
	text_position_start: number | null;
	color: string;
	note: string | null;
	created_at: string;
	updated_at: string;
	page_key: string;
}

/** URL별 하이라이트 개수(`get_highlight_counts` RPC의 반환 행) */
export interface HighlightCountRow {
	url: string;
	count: number;
}

/** 페이지 키별 하이라이트 개수 */
export interface HighlightCountByPageKeyRow {
	page_key: string;
	count: number;
}

const INSERT_COLUMNS = [
	"url",
	"title",
	"favIconUrl",
	"exact_text",
	"prefix_text",
	"suffix_text",
	"text_position_start",
	"color",
	"note",
] as const;

const UPDATE_COLUMNS = ["color", "note"] as const;

/** 키가 채워진 행은 키로, 키가 비어 있는 옛 행은 원본 URL에서 계산한 키로 판정한다. 계산할 수 없는 URL은 null(어느 페이지에도 속하지 않는다) */
const effectivePageKey = (row: { page_key: string; url: string }) => {
	try {
		return row.page_key || getPageKey(row.url);
	} catch {
		return null;
	}
};

/**
 * 내 하이라이트 조회와 변경. 모든 쿼리가 `user_id = 현재 사용자`를 조건으로 가진다.
 * @description api_server 역할은 RLS가 모든 행을 열어 두므로 누구의 하이라이트인지는 여기서만 걸러진다.
 * 행은 DB가 `to_jsonb`로 만든다(PostgREST와 같은 직렬화, 시각은 마이크로초까지 — 페이지 커서가 쓴다).
 * page_key는 주소에서 서버가 계산하고, 아직 키가 비어 있는 옛 행은 읽은 뒤 URL로 다시 판정한다(`fetchAllByPageKeyBatched`가 하던 일).
 */
@Injectable()
export class HighlightsStore {
	constructor(private readonly prisma: PrismaService) {}

	/**
	 * 페이지 하나의 하이라이트를 모두 id 순으로(`getHighlightsByUrl`).
	 * @description 키가 비어 있는 옛 행은 원본 URL 접두로 먼저 좁히고, 읽은 뒤 키를 다시 비교한다.
	 */
	async findByUrl(userId: string, url: string): Promise<HighlightRow[]> {
		const pageKey = pageKeyOf(url);
		const rows = await this.prisma.$queryRaw<
			{ row: HighlightRow }[]
		>(Prisma.sql`
			select to_jsonb(h) as row from memo.highlight h
			where h.user_id = ${userId}::uuid
				and h.page_key in (${pageKey}, '')
				and h.url like ${getLegacyUrlPrefixPattern(pageKey)}
			order by h.id asc`);

		return rows
			.map(({ row }) => row)
			.filter((row) => effectivePageKey(row) === pageKey);
	}

	/**
	 * 여러 주소가 가리키는 페이지의 하이라이트를 id 순으로(`getHighlightsByUrls`). 주소는 page_key로 바꿔 중복을 없앤다.
	 * @description 원본은 주소를 묶음으로 나눠 묶음마다 읽었지만 여기서는 한 번에 읽는다(묶음 경계가 없어 id 순이 전체에 걸린다).
	 * 주소 형식이 아닌 항목이 있으면 InvalidInputError(원본도 키를 못 만들어 던졌다).
	 */
	async findByUrls(userId: string, urls: string[]): Promise<HighlightRow[]> {
		const pageKeys = Array.from(new Set(urls.filter(Boolean).map(pageKeyOf)));

		if (pageKeys.length === 0) {
			return [];
		}

		const rows = await this.prisma.$queryRaw<
			{ row: HighlightRow }[]
		>(Prisma.sql`
			select to_jsonb(h) as row from memo.highlight h
			where h.user_id = ${userId}::uuid
				and (h.page_key = any(${pageKeys}::text[]) or h.page_key = '')
			order by h.id asc`);
		const wanted = new Set(pageKeys);

		return rows
			.map(({ row }) => row)
			.filter((row) => {
				const key = effectivePageKey(row);

				return key !== null && wanted.has(key);
			});
	}

	/** 내 하이라이트 한 건을 id로(`getHighlightById`). 없거나 남의 것이면 null */
	async findById(userId: string, id: number): Promise<HighlightRow | null> {
		const rows = await this.prisma.$queryRaw<
			{ row: HighlightRow }[]
		>(Prisma.sql`
			select to_jsonb(h) as row from memo.highlight h
			where h.id = ${String(id)}::bigint and h.user_id = ${userId}::uuid`);

		return rows[0]?.row ?? null;
	}

	/**
	 * 내 하이라이트 목록을 최신순으로 한 페이지(`getHighlightsPaginated`). 색 필터와 인용문·메모 검색을 지원한다.
	 * @description 정렬은 (생성 시각 내림차순, id 내림차순)이고 커서는 그 뒤 위치다. 검색어는 `%` `_`를 이스케이프하지 않는 ilike다(원본과 같다).
	 */
	async list(
		userId: string,
		query: HighlightListQuery,
	): Promise<HighlightRow[]> {
		const conditions: Prisma.Sql[] = [Prisma.sql`h.user_id = ${userId}::uuid`];

		if (query.color) {
			conditions.push(Prisma.sql`h.color = ${query.color}`);
		}

		if (query.searchQuery) {
			const pattern = `%${query.searchQuery}%`;

			conditions.push(
				Prisma.sql`(h.exact_text ilike ${pattern} or h.note ilike ${pattern})`,
			);
		}

		if (query.cursor) {
			const value = Prisma.sql`${query.cursor.value}::timestamptz`;

			conditions.push(
				Prisma.sql`(h.created_at < ${value} or (h.created_at = ${value} and h.id < ${query.cursor.id}::bigint))`,
			);
		}

		const rows = await this.prisma.$queryRaw<
			{ row: HighlightRow }[]
		>(Prisma.sql`
			select to_jsonb(h) as row from memo.highlight h
			where ${Prisma.join(conditions, " and ")}
			order by h.created_at desc, h.id desc
			limit ${query.limit}`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 하이라이트를 저장하고 저장된 행을 돌려준다(`insertHighlight`). 소유자는 항상 현재 사용자다.
	 * @description page_key는 url에서 서버가 계산한다. 이 주소의 활성 메모가 없으면 DB 트리거(ensure_memo_for_highlight)가 같은 문장 안에서 빈 메모를 만든다.
	 */
	async insert(
		userId: string,
		highlight: CreateHighlightDto,
	): Promise<HighlightRow[]> {
		const payload = {
			...toPayload(highlight, INSERT_COLUMNS),
			user_id: userId,
			page_key: pageKeyOf(highlight.url),
		};
		const rows = await this.prisma.$queryRaw<
			{ row: HighlightRow }[]
		>(Prisma.sql`
			insert into memo.highlight as t (user_id, url, title, "favIconUrl", exact_text, prefix_text, suffix_text, text_position_start, color, note, page_key)
			select user_id, url, title, "favIconUrl", exact_text, prefix_text, suffix_text, text_position_start, coalesce(color, 'yellow'), note, page_key
			from jsonb_populate_record(null::memo.highlight, ${JSON.stringify(payload)}::jsonb)
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 내 하이라이트의 색·메모를 바꾸고 바뀐 행을 돌려준다(`updateHighlight`). 없거나 남의 것이면 빈 배열이다.
	 * @description `scopeUrl`을 주면 그 주소의 하이라이트일 때만 바꾼다. 수정 시각은 서버가 now()로 찍는다. 바꿀 필드가 없으면 InvalidInputError.
	 */
	async update(
		userId: string,
		id: number,
		changes: UpdateHighlightDto,
	): Promise<HighlightRow[]> {
		const payload = toPayload(changes, UPDATE_COLUMNS);
		const columns = Object.keys(payload);

		if (columns.length === 0) {
			throw new InvalidInputError("바꿀 필드가 없습니다");
		}

		const assignments = Prisma.join(
			columns.map(
				(column) =>
					Prisma.sql`${quoteColumn(column)} = r.${quoteColumn(column)}`,
			),
			", ",
		);
		const scope = changes.scopeUrl
			? Prisma.sql`and t.url = ${changes.scopeUrl}`
			: Prisma.empty;
		const rows = await this.prisma.$queryRaw<
			{ row: HighlightRow }[]
		>(Prisma.sql`
			update memo.highlight as t set ${assignments}, updated_at = now()
			from jsonb_populate_record(null::memo.highlight, ${JSON.stringify(payload)}::jsonb) r
			where t.id = ${String(id)}::bigint and t.user_id = ${userId}::uuid ${scope}
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 내 하이라이트를 지우고 지운 행을 돌려준다(`deleteHighlight`). 없거나 남의 것이거나 `scopeUrl`이 다르면 빈 배열이다.
	 * @description 그 하이라이트에서 만든 메모는 남고, 연결 행의 highlight_id만 비워진다(FK ON DELETE SET NULL).
	 */
	async remove(
		userId: string,
		id: number,
		scopeUrl?: string,
	): Promise<HighlightRow[]> {
		const scope = scopeUrl ? Prisma.sql`and t.url = ${scopeUrl}` : Prisma.empty;
		const rows = await this.prisma.$queryRaw<
			{ row: HighlightRow }[]
		>(Prisma.sql`
			delete from memo.highlight as t
			where t.id = ${String(id)}::bigint and t.user_id = ${userId}::uuid ${scope}
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 주소별 내 하이라이트 개수(`getHighlightCounts`, 원본은 RPC `get_highlight_counts`). 저장된 원본 URL과 정확히 같은 것만 센다.
	 * @description 개수가 0인 주소는 결과에 없다(호출 측이 없으면 0으로 취급한다). RPC는 RLS에 기대므로 부르지 않고 같은 집계를 사용자 조건과 함께 직접 한다.
	 */
	async countByUrls(
		userId: string,
		urls: string[],
	): Promise<HighlightCountRow[]> {
		if (urls.length === 0) {
			return [];
		}

		return this.prisma.$queryRaw<HighlightCountRow[]>(Prisma.sql`
			select h.url, count(*)::int as count from memo.highlight h
			where h.user_id = ${userId}::uuid and h.url = any(${urls}::text[])
			group by h.url
			order by h.url`);
	}

	/**
	 * 페이지 키별 내 하이라이트 개수(`getHighlightCountsByPageKeys`). 키가 채워진 행과 키가 빈 옛 행을 함께 센다.
	 * @description 키가 채워진 행은 SQL로 묶어 세고, 키가 빈 행은 URL에서 키를 계산해 보탠다(계산할 수 없는 URL은 센 적 없다).
	 */
	async countByPageKeys(
		userId: string,
		pageKeys: string[],
	): Promise<HighlightCountByPageKeyRow[]> {
		const wanted = Array.from(new Set(pageKeys.filter(Boolean)));

		if (wanted.length === 0) {
			return [];
		}

		const [keyed, legacy] = await Promise.all([
			this.prisma.$queryRaw<HighlightCountByPageKeyRow[]>(Prisma.sql`
				select h.page_key, count(*)::int as count from memo.highlight h
				where h.user_id = ${userId}::uuid and h.page_key = any(${wanted}::text[])
				group by h.page_key`),
			this.prisma.$queryRaw<{ url: string }[]>(Prisma.sql`
				select h.url from memo.highlight h
				where h.user_id = ${userId}::uuid and h.page_key = ''`),
		]);
		const counts = new Map<string, number>(
			keyed.map(({ page_key, count }) => [page_key, count]),
		);
		const wantedSet = new Set(wanted);

		for (const { url } of legacy) {
			const key = effectivePageKey({ page_key: "", url });

			if (key !== null && wantedSet.has(key)) {
				counts.set(key, (counts.get(key) ?? 0) + 1);
			}
		}

		return Array.from(counts, ([page_key, count]) => ({ page_key, count }));
	}
}
