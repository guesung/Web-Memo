import { Module } from "@nestjs/common";
import { MailModule } from "../mail/mail.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { WeeklyMemoReportController } from "./weekly-memo-report.controller.js";
import { WeeklyMemoReportService } from "./weekly-memo-report.service.js";
import { WeeklyMemoReportStore } from "./weekly-memo-report.store.js";

@Module({
	imports: [PrismaModule, MailModule],
	controllers: [WeeklyMemoReportController],
	providers: [WeeklyMemoReportService, WeeklyMemoReportStore],
})
export class WeeklyMemoReportModule {}
