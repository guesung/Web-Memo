import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module.js";
import { BlogCatalogController } from "./blog-catalog.controller.js";
import { BlogCatalogService } from "./blog-catalog.service.js";
import { BlogCatalogStore } from "./blog-catalog.store.js";

@Module({
	imports: [PrismaModule],
	controllers: [BlogCatalogController],
	providers: [BlogCatalogService, BlogCatalogStore],
})
export class BlogCatalogModule {}
