import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type RoleCode } from "../src/generated/prisma/client.js";
import { AppModule } from "../src/app.module.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for expense tests");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const suffix = Math.random().toString(36).slice(2, 10);
const PASSWORD = "correct horse battery";
const email = (tag: string) => `${tag}-${suffix}@test.local`;

let app: INestApplication;
let server: Parameters<typeof request>[0];

async function sessionFor(tag: string): Promise<string> {
  await request(server)
    .post("/api/v1/auth/register")
    .send({ email: email(tag), password: PASSWORD, displayName: tag })
    .expect(201);
  const res = await request(server)
    .post("/api/v1/auth/login")
    .send({ email: email(tag), password: PASSWORD })
    .expect(200);
  return res.headers["set-cookie"]![0]!.split(";")[0]!;
}

async function createTenant(cookie: string, slug: string): Promise<string> {
  const res = await request(server)
    .post("/api/v1/tenants")
    .set("Cookie", cookie)
    .send({ name: `Tenant ${slug}`, slug })
    .expect(201);
  return res.body.id as string;
}

async function addMember(tenantId: string, tag: string, roleCode: RoleCode): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: email(tag) } });
  const membership = await prisma.tenantMembership.create({
    data: { tenantId, userId: user.id, status: "active", joinedAt: new Date() },
  });
  const role = await prisma.role.findUniqueOrThrow({
    where: { tenantId_roleCode: { tenantId, roleCode } },
  });
  await prisma.grant.create({ data: { tenantId, membershipId: membership.id, roleId: role.id } });
  return user.id;
}

async function createVehicle(tenantId: string, cookie: string, plate: string): Promise<string> {
  const res = await request(server)
    .post(`/api/v1/tenants/${tenantId}/vehicles`)
    .set("Cookie", cookie)
    .send({
      plateNumber: plate,
      emirate: "dubai",
      category: "Sedan",
      make: "Toyota",
      model: "Camry",
      fuelType: "petrol",
      ownership: "leased",
    })
    .expect(201);
  return res.body.id as string;
}

describe("expense ledger", () => {
  let tenantA: string;
  let ownerA: string;
  let ownerB: string;
  let financeCookie: string;
  let driverCookie: string;
  let vehicle: string;
  let fuelId: string;
  const base = () => `/api/v1/tenants/${tenantA}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1");
    await app.init();
    server = app.getHttpServer();

    ownerA = await sessionFor("exp-owner-a");
    ownerB = await sessionFor("exp-owner-b");
    tenantA = await createTenant(ownerA, `exp-a-${suffix}`);
    await createTenant(ownerB, `exp-b-${suffix}`);

    financeCookie = await sessionFor("exp-finance-a");
    await addMember(tenantA, "exp-finance-a", "finance_officer");
    driverCookie = await sessionFor("exp-driver-a");
    await addMember(tenantA, "exp-driver-a", "driver");

    vehicle = await createVehicle(tenantA, ownerA, `EXP ${suffix.slice(0, 4)} 1`);
  });

  afterAll(async () => {
    await app.close();
  });

  it("records a fuel entry with litres and unit price", async () => {
    const res = await request(server)
      .post(`${base()}/expenses`)
      .set("Cookie", financeCookie)
      .send({
        clientRef: `fuel-${suffix}-1`,
        vehicleId: vehicle,
        category: "fuel",
        expenseOn: "2026-11-20",
        amount: "150.00",
        taxAmount: "7.14",
        litres: "40.000",
        unitPrice: "3.750",
        odometer: 12000,
        vendorName: "ENOC",
      })
      .expect(201);
    fuelId = res.body.id as string;
    expect(Number(res.body.amount)).toBe(150);
    expect(res.body.currency).toBe("AED");
  });

  it("replays the same clientRef without creating a second entry", async () => {
    const res = await request(server)
      .post(`${base()}/expenses`)
      .set("Cookie", financeCookie)
      .send({
        clientRef: `fuel-${suffix}-1`,
        vehicleId: vehicle,
        category: "fuel",
        expenseOn: "2026-11-20",
        amount: "150.00",
        litres: "40.000",
        unitPrice: "3.750",
      })
      .expect(201);
    expect(res.body.id).toBe(fuelId);
    const count = await prisma.expense.count({
      where: { tenantId: tenantA, clientRef: `fuel-${suffix}-1` },
    });
    expect(count).toBe(1);
  });

  it("rejects a fuel entry without litres and unit price", async () => {
    await request(server)
      .post(`${base()}/expenses`)
      .set("Cookie", financeCookie)
      .send({
        clientRef: `fuel-${suffix}-bad`,
        vehicleId: vehicle,
        category: "fuel",
        expenseOn: "2026-11-20",
        amount: "150.00",
      })
      .expect(400);
  });

  it("refuses a driver who is not linked to a trip or job", async () => {
    await request(server)
      .post(`${base()}/expenses`)
      .set("Cookie", driverCookie)
      .send({
        clientRef: `toll-${suffix}-1`,
        vehicleId: vehicle,
        category: "toll",
        expenseOn: "2026-11-20",
        amount: "4.00",
      })
      .expect(403);
  });

  it("lists by vehicle and category and reads one entry", async () => {
    const list = await request(server)
      .get(`${base()}/expenses?vehicleId=${vehicle}&category=fuel`)
      .set("Cookie", financeCookie)
      .expect(200);
    expect(list.body.items.map((i: { id: string }) => i.id)).toContain(fuelId);

    await request(server)
      .get(`${base()}/expenses/${fuelId}`)
      .set("Cookie", financeCookie)
      .expect(200);
  });

  it("keeps expenses tenant-scoped", async () => {
    await request(server)
      .get(`${base()}/expenses/${fuelId}`)
      .set("Cookie", ownerB)
      .expect((res) => expect([403, 404]).toContain(res.status));
  });
});
