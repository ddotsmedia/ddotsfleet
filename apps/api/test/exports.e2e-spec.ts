import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import ExcelJS from "exceljs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type RoleCode } from "../src/generated/prisma/client.js";
import { AppModule } from "../src/app.module.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for export tests");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const suffix = Math.random().toString(36).slice(2, 10);
const PASSWORD = "correct horse battery";
const email = (tag: string) => `${tag}-${suffix}@test.local`;

let app: INestApplication;
let server: Parameters<typeof request>[0];

/** Collects the raw response body so binary formats can be inspected. */
const binary = (
  res: { on(event: string, fn: (...args: unknown[]) => void): unknown },
  cb: (err: Error | null, body: Buffer) => void,
) => {
  const chunks: Buffer[] = [];
  res.on("data", (c) => chunks.push(c as Buffer));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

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

async function addMember(tenantId: string, tag: string, roleCode: RoleCode): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: email(tag) } });
  const membership = await prisma.tenantMembership.create({
    data: { tenantId, userId: user.id, status: "active", joinedAt: new Date() },
  });
  const role = await prisma.role.findUniqueOrThrow({
    where: { tenantId_roleCode: { tenantId, roleCode } },
  });
  await prisma.grant.create({ data: { tenantId, membershipId: membership.id, roleId: role.id } });
}

describe("exports", () => {
  let tenantId: string;
  let owner: string;
  let driver: string;
  let plate: string;
  const base = () => `/api/v1/tenants/${tenantId}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1");
    await app.init();
    server = app.getHttpServer();

    owner = await sessionFor("exp-owner");
    const created = await request(server)
      .post("/api/v1/tenants")
      .set("Cookie", owner)
      .send({ name: `Exports ${suffix}`, slug: `exports-${suffix}` })
      .expect(201);
    tenantId = created.body.id as string;

    driver = await sessionFor("exp-driver");
    await addMember(tenantId, "exp-driver", "driver");

    plate = `EXP ${suffix.slice(0, 4)}`.toUpperCase();
    const vehicle = await request(server)
      .post(`${base()}/vehicles`)
      .set("Cookie", owner)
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

    await request(server)
      .post(`${base()}/expenses`)
      .set("Cookie", owner)
      .send({
        clientRef: `exp-export-${suffix}-1`,
        vehicleId: vehicle.body.id,
        category: "toll",
        expenseOn: "2026-11-20",
        amount: "12.50",
        vendorName: '=HYPERLINK("http://x")',
        note: 'Salik, "peak" hour',
      })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  it("exports expenses as CSV with formula and quoting protection", async () => {
    const res = await request(server)
      .get(`${base()}/exports/expenses?format=csv`)
      .set("Cookie", owner)
      .expect(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toContain("attachment");
    const text = res.text.replace(/^\uFEFF/, "");
    expect(text.split("\r\n")[0]).toBe(
      "Date,Vehicle plate,Category,Vendor,Amount,Tax,Currency,Litres,Unit price,Odometer,Note",
    );
    expect(text).toContain(plate);
    expect(text).toContain("'=HYPERLINK");
    expect(text).toContain('"Salik, ""peak"" hour"');
  });

  it("defaults to CSV when no format is given", async () => {
    const res = await request(server)
      .get(`${base()}/exports/expenses`)
      .set("Cookie", owner)
      .expect(200);
    expect(res.headers["content-type"]).toContain("text/csv");
  });

  it("exports expenses as a readable XLSX workbook", async () => {
    const res = await request(server)
      .get(`${base()}/exports/expenses?format=xlsx`)
      .set("Cookie", owner)
      .buffer(true)
      .parse(binary)
      .expect(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as Buffer as unknown as ArrayBuffer);
    const sheet = workbook.worksheets[0]!;
    expect(sheet.getCell(1, 2).value).toBe("Vehicle plate");
    expect(sheet.getCell(2, 2).value).toBe(plate);
    expect(sheet.getCell(2, 5).value).toBe("12.50");
  });

  it("exports expenses as PDF", async () => {
    const res = await request(server)
      .get(`${base()}/exports/expenses?format=pdf`)
      .set("Cookie", owner)
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect(res.headers["content-type"]).toContain("application/pdf");
    expect(
      Buffer.from(res.body as Buffer)
        .subarray(0, 4)
        .toString("latin1"),
    ).toBe("%PDF");
  });

  it("exports vehicles as CSV", async () => {
    const res = await request(server)
      .get(`${base()}/exports/vehicles?format=csv`)
      .set("Cookie", owner)
      .expect(200);
    expect(res.text).toContain(plate);
  });

  it("rejects unknown formats", async () => {
    await request(server)
      .get(`${base()}/exports/expenses?format=docx`)
      .set("Cookie", owner)
      .expect(400);
    await request(server)
      .get(`${base()}/exports/vehicles?format=pdf`)
      .set("Cookie", owner)
      .expect(400);
  });

  it("refuses drivers, who lack expense:read", async () => {
    await request(server)
      .get(`${base()}/exports/expenses?format=csv`)
      .set("Cookie", driver)
      .expect(403);
  });

  it("audits each export", async () => {
    const count = await prisma.auditEvent.count({
      where: { tenantId, entityType: "export", action: "export_expenses" },
    });
    expect(count).toBeGreaterThanOrEqual(4);
  });
});
