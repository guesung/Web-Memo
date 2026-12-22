import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { MailModule } from "../mail/mail.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { WeeklyMemoReportController } from "./weekly-memo-report.controller.js";
import { WeeklyMemoReportService } from "./weekly-memo-report.service.js";
import { WeeklyMemoReportStore } from "./weekly-memo-report.store.js";
import { WeeklyReportTestController } from "./weekly-report-test.controller.js";

@Module({
	imports: [PrismaModule, MailModule, AuthModule],
	controllers: [WeeklyMemoReportController, WeeklyReportTestController],
	providers: [WeeklyMemoReportService, WeeklyMemoReportStore],
})
export class WeeklyMemoReportModule {}
