import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { CategoriesController } from "./categories.controller.js";
import { CategoriesStore } from "./categories.store.js";

@Module({
	imports: [AuthModule, PrismaModule],
	controllers: [CategoriesController],
	providers: [CategoriesStore],
})
export class CategoriesModule {}
