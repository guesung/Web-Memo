import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { MemosController } from "./memos.controller.js";
import { MemosStore } from "./memos.store.js";
import { PublicMemoStatsController } from "./public-memo-stats.controller.js";

@Module({
	imports: [AuthModule, PrismaModule],
	controllers: [MemosController, PublicMemoStatsController],
	providers: [MemosStore],
})
export class MemosModule {}
