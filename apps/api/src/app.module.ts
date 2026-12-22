import { Module, ValidationPipe } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_PIPE } from "@nestjs/core";
import { AdminModule } from "./admin/admin.module.js";
import { BlogCatalogModule } from "./blog-catalog/blog-catalog.module.js";
import { BlogReadingModule } from "./blog-reading/blog-reading.module.js";
import { CategoriesModule } from "./categories/categories.module.js";
import { validateEnv } from "./config/env.validation.js";
import { DailyArticleReminderModule } from "./daily-article-reminder/daily-article-reminder.module.js";
import { FavoritesModule } from "./favorites/favorites.module.js";
import { FeedbackModule } from "./feedback/feedback.module.js";
import { HealthModule } from "./health/health.module.js";
import { HighlightMemosModule } from "./highlight-memos/highlight-memos.module.js";
import { HighlightsModule } from "./highlights/highlights.module.js";
import { KakaoAuthModule } from "./kakao-auth/kakao-auth.module.js";
import { MemosModule } from "./memos/memos.module.js";
import { NoticesModule } from "./notices/notices.module.js";
import { NotificationsModule } from "./notifications/notifications.module.js";
import { RateLimitModule } from "./rate-limit/rate-limit.module.js";
import { SettingsModule } from "./settings/settings.module.js";
import { SignupModule } from "./signup/signup.module.js";
import { SlackDeliveryFilter } from "./slack/slack-delivery.filter.js";
import { WeeklyMemoReportModule } from "./weekly-memo-report/weekly-memo-report.module.js";
import { WeeklyReportModule } from "./weekly-report/weekly-report.module.js";
import { WelcomeEmailModule } from "./welcome-email/welcome-email.module.js";

@Module({
	imports: [
		ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
		RateLimitModule,
		HealthModule,
		FeedbackModule,
		SignupModule,
		WeeklyReportModule,
		WeeklyMemoReportModule,
		DailyArticleReminderModule,
		WelcomeEmailModule,
		KakaoAuthModule,
		BlogCatalogModule,
		MemosModule,
		CategoriesModule,
		FavoritesModule,
		HighlightsModule,
		HighlightMemosModule,
		SettingsModule,
		NoticesModule,
		NotificationsModule,
		BlogReadingModule,
		AdminModule,
	],
	providers: [
		// main.ts의 app.useGlobalPipes 대신 여기 등록하면 테스트 모듈(Test.createTestingModule)에도 똑같이 적용된다
		{
			provide: APP_PIPE,
			useValue: new ValidationPipe({ whitelist: true, transform: true }),
		},
		{ provide: APP_FILTER, useClass: SlackDeliveryFilter },
	],
})
export class AppModule {}
