import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module.js";
import { DailyArticleReminderController } from "./daily-article-reminder.controller.js";
import { DailyArticleReminderService } from "./daily-article-reminder.service.js";
import { DailyArticleReminderStore } from "./daily-article-reminder.store.js";
import { ExpoPushService } from "./expo-push.service.js";

@Module({
	imports: [PrismaModule],
	controllers: [DailyArticleReminderController],
	providers: [
		DailyArticleReminderService,
		DailyArticleReminderStore,
		ExpoPushService,
	],
})
export class DailyArticleReminderModule {}
