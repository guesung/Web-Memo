import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module.js";
import { NoticesController } from "./notices.controller.js";
import { NoticesStore } from "./notices.store.js";

@Module({
	imports: [PrismaModule],
	controllers: [NoticesController],
	providers: [NoticesStore],
})
export class NoticesModule {}
