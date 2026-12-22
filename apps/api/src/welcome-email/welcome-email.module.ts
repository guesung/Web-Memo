import { Module } from "@nestjs/common";
import { MailModule } from "../mail/mail.module.js";
import { WelcomeEmailController } from "./welcome-email.controller.js";
import { WelcomeEmailService } from "./welcome-email.service.js";

@Module({
	imports: [MailModule],
	controllers: [WelcomeEmailController],
	providers: [WelcomeEmailService],
})
export class WelcomeEmailModule {}
