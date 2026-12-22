import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { SettingsController } from "./settings.controller.js";
import { SettingsStore } from "./settings.store.js";

@Module({
	imports: [AuthModule, PrismaModule],
	controllers: [SettingsController],
	providers: [SettingsStore],
})
export class SettingsModule {}
