import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { AdminGuard } from "./admin.guard.js";
import { AdminStore } from "./admin.store.js";
import { AdminMeController } from "./admin-me.controller.js";

@Module({
	imports: [AuthModule, PrismaModule],
	controllers: [AdminMeController],
	providers: [AdminStore, AdminGuard],
})
export class AdminModule {}
