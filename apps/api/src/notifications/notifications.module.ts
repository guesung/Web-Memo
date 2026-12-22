import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { NotificationSchedulesController } from "./notification-schedules.controller.js";
import { NotificationSchedulesStore } from "./notification-schedules.store.js";
import { NotificationSettingsController } from "./notification-settings.controller.js";
import { NotificationSettingsStore } from "./notification-settings.store.js";
import { PushTokensController } from "./push-tokens.controller.js";
import { PushTokensStore } from "./push-tokens.store.js";

@Module({
	imports: [AuthModule, PrismaModule],
	controllers: [
		NotificationSettingsController,
		PushTokensController,
		NotificationSchedulesController,
	],
	providers: [
		NotificationSettingsStore,
		PushTokensStore,
		NotificationSchedulesStore,
	],
})
export class NotificationsModule {}
