import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PrismaModule } from "../prisma/prisma.module.js";
import { BlogReadingController } from "./blog-reading.controller.js";
import { BlogReadingStore } from "./blog-reading.store.js";

@Module({
	imports: [AuthModule, PrismaModule],
	controllers: [BlogReadingController],
	providers: [BlogReadingStore],
})
export class BlogReadingModule {}
