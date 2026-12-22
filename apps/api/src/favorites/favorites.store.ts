import { Injectable } from "@nestjs/common";
import { pageKeyOf } from "../common/page-key.js";
import { Prisma } from "../generated/prisma/client.js";
import { toPayload } from "../memos/memo-write-payload.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { FavoriteInputDto } from "./favorite-write.dto.js";

/** 즐겨찾기 한 행. PostgREST `select("*")`와 같은 모양(snake_case, 파비콘 열만 `favIconUrl`)이다 */
export interface FavoriteRow {
	id: number;
	user_id: string;
	url: string;
	page_key: string;
	title: string;
	favIconUrl: string | null;
	created_at: string;
}

const getHostname = (url: string): string | null => {
	try {
		return new URL(url).hostname;
	} catch {
		return null;
	}
};

/** 새 즐겨찾기에서 받는 열(원본 클라이언트가 넣던 것). 소유자·page_key는 서버가 정한다 */
const INSERT_COLUMNS = ["url", "title", "favIconUrl"] as const;

/**
 * 내 즐겨찾기 조회와 변경. 모든 쿼리가 `user_id = 현재 사용자`를 조건으로 가진다.
 * @description api_server 역할은 RLS가 모든 행을 열어 두므로 누구의 즐겨찾기인지는 여기서만 걸러진다.
 * page_key는 주소에서 서버가 계산한다(`packages/shared`의 `getPageKey`와 같은 규칙). 주소 형식이 아니면 InvalidInputError.
 */
@Injectable()
export class FavoritesStore {
	constructor(private readonly prisma: PrismaService) {}

	/** 내 즐겨찾기를 최신순으로 모두(`getFavorites`) */
	async list(userId: string): Promise<FavoriteRow[]> {
		const rows = await this.prisma.$queryRaw<{ row: FavoriteRow }[]>(Prisma.sql`
			select to_jsonb(f) as row from memo.favorite f
			where f.user_id = ${userId}::uuid
			order by f.created_at desc, f.id desc`);

		return rows.map(({ row }) => row);
	}

	/** 페이지 식별값이 같은 즐겨찾기(`getFavoriteByUrl`). 없으면 null */
	async findByUrl(userId: string, url: string): Promise<FavoriteRow | null> {
		const rows = await this.prisma.$queryRaw<{ row: FavoriteRow }[]>(Prisma.sql`
			select to_jsonb(f) as row from memo.favorite f
			where f.user_id = ${userId}::uuid and f.page_key = ${pageKeyOf(url)}
			limit 1`);

		return rows[0]?.row ?? null;
	}

	/**
	 * 여러 즐겨찾기를 저장한다(`addFavorites`). 이미 있는 페이지는 덮어쓰지 않고 그대로 둔다.
	 * @description 한 문장이라 전부 저장되거나 전부 안 된다. 한 요청 안에 같은 페이지가 여러 번 있으면 먼저 온 것만 남는다.
	 * 주소가 형식에 맞지 않는 행이 하나라도 있으면 아무것도 저장하지 않고 InvalidInputError.
	 */
	async addMany(userId: string, favorites: FavoriteInputDto[]): Promise<void> {
		if (favorites.length === 0) {
			return;
		}

		const rows = favorites.map((favorite) => ({
			...toPayload(
				{ ...favorite, favIconUrl: favorite.favIconUrl ?? null },
				INSERT_COLUMNS,
			),
			user_id: userId,
			page_key: pageKeyOf(favorite.url),
			created_at: favorite.createdAt ?? null,
		}));

		await this.prisma.$executeRaw(Prisma.sql`
			insert into memo.favorite (user_id, url, page_key, title, "favIconUrl", created_at)
			select user_id, url, page_key, title, "favIconUrl", coalesce(created_at, now())
			from jsonb_populate_recordset(null::memo.favorite, ${JSON.stringify(rows)}::jsonb)
			on conflict (user_id, page_key) do nothing`);
	}

	/**
	 * 즐겨찾기 한 건을 추가하고 만든 행을 돌려준다(`addFavorite`). 제목은 trim한다.
	 * @description 이미 있는 페이지면 덮어쓰지 않고 DB의 UNIQUE가 23505로 막는다(컨트롤러가 409로 바꾼다).
	 */
	async add(
		userId: string,
		favorite: { url: string; title: string },
	): Promise<FavoriteRow> {
		const payload = {
			...toPayload(
				{ url: favorite.url, title: favorite.title.trim(), favIconUrl: null },
				INSERT_COLUMNS,
			),
			user_id: userId,
			page_key: pageKeyOf(favorite.url),
		};
		const rows = await this.prisma.$queryRaw<{ row: FavoriteRow }[]>(Prisma.sql`
			insert into memo.favorite as t (user_id, url, page_key, title, "favIconUrl")
			select user_id, url, page_key, title, "favIconUrl"
			from jsonb_populate_record(null::memo.favorite, ${JSON.stringify(payload)}::jsonb)
			returning to_jsonb(t) as row`);

		return rows[0].row;
	}

	/**
	 * 내 즐겨찾기의 주소·제목을 바꾸고 바뀐 행을 돌려준다(`updateFavorite`). 없거나 남의 것이면 null이다.
	 * @description page_key를 다시 계산하고, 호스트가 `previousUrl`과 달라지면 저장된 파비콘을 비운다.
	 * 같은 페이지의 즐겨찾기가 이미 있으면 23505(컨트롤러가 409로 바꾼다).
	 */
	async update(
		userId: string,
		id: number,
		changes: { url: string; title: string; previousUrl: string },
	): Promise<FavoriteRow | null> {
		const payload = toPayload(
			{ url: changes.url, title: changes.title.trim() },
			["url", "title"],
		);
		const clearsIcon =
			getHostname(changes.url) !== getHostname(changes.previousUrl);
		const row = {
			...payload,
			page_key: pageKeyOf(changes.url),
			...(clearsIcon ? { favIconUrl: null } : {}),
		};
		const iconAssignment = clearsIcon
			? Prisma.sql`, "favIconUrl" = r."favIconUrl"`
			: Prisma.empty;
		const rows = await this.prisma.$queryRaw<{ row: FavoriteRow }[]>(Prisma.sql`
			update memo.favorite as t
			set url = r.url, page_key = r.page_key, title = r.title${iconAssignment}
			from jsonb_populate_record(null::memo.favorite, ${JSON.stringify(row)}::jsonb) r
			where t.id = ${String(id)}::bigint and t.user_id = ${userId}::uuid
			returning to_jsonb(t) as row`);

		return rows[0]?.row ?? null;
	}

	/** 페이지 식별값이 같은 내 즐겨찾기를 지운다(`removeFavoriteByUrl`). 없으면 아무 일도 없다 */
	async removeByUrl(userId: string, url: string): Promise<void> {
		await this.prisma.$executeRaw(Prisma.sql`
			delete from memo.favorite
			where user_id = ${userId}::uuid and page_key = ${pageKeyOf(url)}`);
	}

	/** id로 내 즐겨찾기를 지운다(`removeFavoriteById`). 없거나 남의 것이면 아무 일도 없다 */
	async removeById(userId: string, id: number): Promise<void> {
		await this.prisma.$executeRaw(Prisma.sql`
			delete from memo.favorite
			where id = ${String(id)}::bigint and user_id = ${userId}::uuid`);
	}
}
