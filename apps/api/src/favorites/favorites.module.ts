import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { FavoritesController } from "./favorites.controller.js";
import { FavoritesStore } from "./favorites.store.js";

@Module({
	imports: [AuthModule, PrismaModule],
	controllers: [FavoritesController],
	providers: [FavoritesStore],
})
export class FavoritesModule {}
