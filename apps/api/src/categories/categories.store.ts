import { Injectable } from "@nestjs/common";
import { InvalidInputError } from "../common/db-errors.js";
import { Prisma } from "../generated/prisma/client.js";
import {
	columnList,
	quoteColumn,
	toPayload,
} from "../memos/memo-write-payload.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
	CreateCategoryDto,
	UpdateCategoryDto,
	UpsertCategoryDto,
} from "./category-write.dto.js";

/** 카테고리 한 행. PostgREST `select("*")`와 같은 모양(snake_case)이다 */
export interface CategoryRow {
	id: number;
	name: string;
	user_id: string | null;
	created_at: string;
	color: string | null;
	memo_count: number | null;
}

/** 새로 만들 때 받는 열. user_id는 토큰의 사용자, memo_count는 메모 트리거, created_at은 DB 기본값이다 */
const INSERT_COLUMNS = ["name", "color"] as const;
const UPSERT_COLUMNS = ["id", "name", "color"] as const;
const UPDATE_COLUMNS = ["name", "color"] as const;

/**
 * 내 카테고리 조회와 변경. 모든 쿼리가 `user_id = 현재 사용자`를 조건으로 가진다.
 * @description api_server 역할은 RLS가 모든 행을 열어 두므로 누구의 카테고리인지는 여기서만 걸러진다.
 * 행은 DB가 `to_jsonb`로 만들어 PostgREST 응답과 같은 직렬화(시각은 마이크로초까지)로 돌려준다.
 */
@Injectable()
export class CategoriesStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 내 카테고리를 만든 순서의 역순으로(`getCategories`) */
	async list(userId: string): Promise<CategoryRow[]> {
		const rows = await this.prisma.$queryRaw<{ row: CategoryRow }[]>(Prisma.sql`
			select to_jsonb(c) as row from memo.category c
			where c.user_id = ${userId}::uuid
			order by c.created_at desc, c.id desc`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 카테고리를 만들고 만든 행을 돌려준다(`insertCategory`). 소유자는 항상 현재 사용자다.
	 * @description 같은 이름(대소문자 무시)이 이미 있으면 DB의 UNIQUE가 23505로 막는다.
	 */
	async insert(userId: string, category: CreateCategoryDto) {
		const payload = toPayload(category, INSERT_COLUMNS);

		payload.user_id = userId;

		const columns = columnList(Object.keys(payload));
		const rows = await this.prisma.$queryRaw<{ row: CategoryRow }[]>(Prisma.sql`
			insert into memo.category as t (${columns})
			select ${columns} from jsonb_populate_record(null::memo.category, ${JSON.stringify(payload)}::jsonb)
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 카테고리 여러 개를 id 기준으로 저장한다(`upsertCategories`). id가 없는 행은 새로 만들고, 있는 행은 내 것일 때만 덮어쓴다.
	 * @description 한 문장이라 전부 저장되거나 전부 안 된다. 남의 id는 `on conflict ... where user_id` 때문에 건너뛰어 결과에 나오지 않는다.
	 * 같은 id가 두 번 있거나 id가 있는 행과 없는 행이 섞이면 InvalidInputError. 만든 시각(`created_at`)은 받지 않는다(새 행은 now()).
	 */
	async upsert(userId: string, categories: UpsertCategoryDto[]) {
		if (categories.length === 0) {
			return [];
		}

		const ids = categories.flatMap((category) =>
			category.id === undefined ? [] : [category.id],
		);

		// 한 문장으로 저장하므로 열 목록이 같다. id가 있는 행과 없는 행이 섞이면 없는 쪽이 id를 NULL로 넣게 된다
		if (ids.length !== 0 && ids.length !== categories.length) {
			throw new InvalidInputError(
				"id가 있는 카테고리와 없는 카테고리를 함께 저장할 수 없습니다",
			);
		}

		if (new Set(ids).size !== ids.length) {
			throw new InvalidInputError("같은 id의 카테고리가 여러 번 들어 있습니다");
		}

		const payloads = categories.map((category) => ({
			...toPayload(category, UPSERT_COLUMNS),
			user_id: userId,
		}));
		const columns = Array.from(new Set(payloads.flatMap(Object.keys)));
		const updatable = columns.filter(
			(column) => column !== "id" && column !== "user_id",
		);
		const assignments = Prisma.join(
			updatable.map(
				(column) =>
					Prisma.sql`${quoteColumn(column)} = excluded.${quoteColumn(column)}`,
			),
			", ",
		);
		const columnSql = columnList(columns);
		const rows = await this.prisma.$queryRaw<{ row: CategoryRow }[]>(Prisma.sql`
			insert into memo.category as t (${columnSql})
			select ${columnSql} from jsonb_populate_recordset(null::memo.category, ${JSON.stringify(payloads)}::jsonb)
			on conflict (id) do update set ${assignments}
			where t.user_id = ${userId}::uuid
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/** 내 카테고리의 이름·색을 바꾸고 바뀐 행을 돌려준다(`updateCategory`). 없거나 남의 것이면 빈 배열이다. 바꿀 필드가 없으면 InvalidInputError */
	async update(userId: string, id: number, changes: UpdateCategoryDto) {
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
		const rows = await this.prisma.$queryRaw<{ row: CategoryRow }[]>(Prisma.sql`
			update memo.category as t set ${assignments}
			from jsonb_populate_record(null::memo.category, ${JSON.stringify(payload)}::jsonb) r
			where t.id = ${String(id)}::bigint and t.user_id = ${userId}::uuid
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}

	/**
	 * 내 카테고리를 지우고 지운 행을 돌려준다(`deleteCategory`). 없거나 남의 것이면 빈 배열이다.
	 * @description 그 카테고리의 메모는 지워지지 않고 category_id만 비워진다(FK ON DELETE SET NULL).
	 */
	async remove(userId: string, id: number) {
		const rows = await this.prisma.$queryRaw<{ row: CategoryRow }[]>(Prisma.sql`
			delete from memo.category as t
			where t.id = ${String(id)}::bigint and t.user_id = ${userId}::uuid
			returning to_jsonb(t) as row`);

		return rows.map(({ row }) => row);
	}
}
