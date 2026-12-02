// A small NestJS backend: orders in PostgreSQL (Prisma), a counter in Redis, settings from SSM and Secrets Manager.
import "reflect-metadata";

import { Body, Controller, Get, Inject, Module, Post } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { PrismaClient } from "@prisma/client";
import Redis from "ioredis";

import { databaseUrl, loadSettings, publicSettings, type Settings } from "./config";

const SETTINGS = "SETTINGS";

@Controller()
class AppController {
  constructor(
    @Inject(SETTINGS) private readonly settings: Settings,
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Redis) private readonly cache: Redis,
  ) {}

  @Get("health")
  async health() {
    const [row] = await this.db.$queryRaw<{ version: string }[]>`select version()`;
    return { stack: "nestjs", db: row.version.split(",")[0], cache: (await this.cache.ping()) === "PONG", settings: publicSettings(this.settings) };
  }

  @Post("orders")
  async create(@Body() body: { item: string }) {
    return this.db.order.create({ data: { item: body.item } }).then(({ createdAt, ...o }) => ({ ...o, created_at: createdAt }));
  }

  @Get("orders")
  async list() {
    const reads = await this.cache.incr("orders:reads");
    const orders = await this.db.order.findMany({ orderBy: { id: "asc" } });
    return { orders: orders.map(({ createdAt, ...o }) => ({ ...o, created_at: createdAt })), reads };
  }
}

async function bootstrap() {
  const settings = await loadSettings();
  @Module({
    controllers: [AppController],
    providers: [
      { provide: SETTINGS, useValue: settings },
      { provide: PrismaClient, useValue: new PrismaClient({ datasourceUrl: databaseUrl(settings) }) },
      { provide: Redis, useValue: new Redis(settings.cacheUrl) },
    ],
  })
  class AppModule {}
  const app = await NestFactory.create(AppModule, { logger: ["error", "warn", "log"] });
  await app.listen(18000, "0.0.0.0");
}

void bootstrap();
