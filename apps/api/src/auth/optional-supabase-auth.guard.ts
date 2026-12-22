import type { ExecutionContext } from "@nestjs/common";
import { Injectable } from "@nestjs/common";
import type { Request } from "express";
import { SupabaseAuthGuard } from "./supabase-auth.guard.js";

/**
 * 로그인 없이도 부를 수 있는 엔드포인트용 가드. `Authorization` 헤더가 없으면 익명으로 통과시키고, 있으면 `SupabaseAuthGuard`와 똑같이 확인한다.
 * @description 헤더를 보냈는데 거절되면(만료·위조) 익명으로 낮춰 받지 않고 401로 답한다 — 로그인한 줄 아는 사용자의 글이 조용히 익명이 되는 것을 막는다
 * (원본 PostgREST도 잘못된 JWT는 401이었다). 확인된 사용자는 `@OptionalUser()`로 읽는다.
 */
@Injectable()
export class OptionalSupabaseAuthGuard extends SupabaseAuthGuard {
	override async canActivate(context: ExecutionContext) {
		const request = context.switchToHttp().getRequest<Request>();

		if (request.header("authorization") === undefined) {
			return true;
		}

		return super.canActivate(context);
	}
}
