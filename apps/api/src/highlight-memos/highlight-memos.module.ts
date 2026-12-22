import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { HighlightMemosController } from "./highlight-memos.controller.js";
import { HighlightMemosStore } from "./highlight-memos.store.js";

@Module({
	imports: [AuthModule, PrismaModule],
	controllers: [HighlightMemosController],
	providers: [HighlightMemosStore],
})
export class HighlightMemosModule {}
