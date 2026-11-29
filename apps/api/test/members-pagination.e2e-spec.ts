import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { AppModule } from "../src/app.module.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for member tests");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const suffix = Math.random().toString(36).slice(2, 10);
const PASSWORD = "correct horse battery";

let app: INestApplication;
let server: Parameters<typeof request>[0];

describe("members list pagination", () => {
  let tenantId: string;
  let owner: string;
  let total: number;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1");
    await app.init();
    server = app.getHttpServer();

    const email = `mem-owner-${suffix}@test.local`;
    await request(server)
      .post("/api/v1/auth/register")
      .send({ email, password: PASSWORD, displayName: "Owner" })
      .expect(201);
    const login = await request(server)
      .post("/api/v1/auth/login")
      .send({ email, password: PASSWORD })
      .expect(200);
    owner = login.headers["set-cookie"]![0]!.split(";")[0]!;
    const created = await request(server)
      .post("/api/v1/tenants")
      .set("Cookie", owner)
      .send({ name: `Mem ${suffix}`, slug: `mem-${suffix}` })
      .expect(201);
    tenantId = created.body.id as string;

    const role = await prisma.role.findUniqueOrThrow({
      where: { tenantId_roleCode: { tenantId, roleCode: "driver" } },
    });
    for (let i = 0; i < 5; i++) {
      const user = await prisma.user.create({
        data: { email: `mem-${i}-${suffix}@test.local`, displayName: `M${i}` },
      });
      const membership = await prisma.tenantMembership.create({
        data: { tenantId, userId: user.id, status: "active", joinedAt: new Date() },
      });
      await prisma.grant.create({
        data: { tenantId, membershipId: membership.id, roleId: role.id },
      });
    }
    total = await prisma.tenantMembership.count({ where: { tenantId } });
  });

  afterAll(async () => {
    await app.close();
  });

  it("walks every member exactly once across pages", async () => {
    const seen: string[] = [];
    let cursor: string | null = null as string | null;
    let pages = 0;
    do {
      const query: string = `limit=2${cursor ? `&cursor=${cursor}` : ""}`;
      const res: { body: { items: { membershipId: string }[]; nextCursor: string | null } } =
        await request(server)
          .get(`/api/v1/tenants/${tenantId}/members?${query}`)
          .set("Cookie", owner)
          .expect(200);
      expect(res.body.items.length).toBeLessThanOrEqual(2);
      seen.push(...res.body.items.map((m) => m.membershipId));
      cursor = res.body.nextCursor;
      pages += 1;
      expect(pages).toBeLessThanOrEqual(total);
    } while (cursor);

    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
    expect(pages).toBe(Math.ceil(total / 2));
  });

  it("rejects a malformed cursor", async () => {
    await request(server)
      .get(`/api/v1/tenants/${tenantId}/members?cursor=not-a-uuid`)
      .set("Cookie", owner)
      .expect(400);
  });
});
