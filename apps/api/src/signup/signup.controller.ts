import {
	Body,
	Controller,
	HttpCode,
	HttpStatus,
	Post,
	UseGuards,
} from "@nestjs/common";
import { ApiWebhookController } from "../openapi/api-docs.js";
import { WebhookSecretGuard } from "../webhook/webhook-secret.guard.js";
import { SignupService } from "./signup.service.js";
import { SignupWebhookDto } from "./signup-webhook.dto.js";

@ApiWebhookController("Webhooks")
@Controller("webhooks/signup")
@UseGuards(WebhookSecretGuard)
export class SignupController {
	constructor(private readonly signupService: SignupService) {}

	@Post()
	@HttpCode(HttpStatus.OK)
	async receive(@Body() body: SignupWebhookDto) {
		await this.signupService.notify(body.record);

		return { status: "success" };
	}
}
