import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { HighlightsController } from "./highlights.controller.js";
import { HighlightsStore } from "./highlights.store.js";

@Module({
	imports: [AuthModule, PrismaModule],
	controllers: [HighlightsController],
	providers: [HighlightsStore],
})
export class HighlightsModule {}
