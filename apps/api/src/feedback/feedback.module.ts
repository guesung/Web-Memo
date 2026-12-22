import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { SlackModule } from "../slack/slack.module.js";
import { FeedbackController } from "./feedback.controller.js";
import { FeedbackService } from "./feedback.service.js";
import { FeedbackStore } from "./feedback.store.js";
import { FeedbackRateLimitGuard } from "./feedback-rate-limit.guard.js";
import { FeedbackSubmitController } from "./feedback-submit.controller.js";

@Module({
	imports: [SlackModule, AuthModule, PrismaModule],
	controllers: [FeedbackController, FeedbackSubmitController],
	providers: [FeedbackService, FeedbackStore, FeedbackRateLimitGuard],
})
export class FeedbackModule {}
