import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { AppModule } from "../src/app.module.js";
import { DocumentsService } from "../src/documents/documents.service.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for document tests");
const SCANNER_TOKEN = "s".repeat(40);
process.env.SCANNER_TOKEN = SCANNER_TOKEN;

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

describe("scanner callback and renewal scheduler", () => {
  let tenantId: string;
  let vehicleId: string;
  let fileObjectId: string;
  let documentId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1");
    await app.init();
    server = app.getHttpServer();

    const owner = await sessionFor("docf-owner");
    const created = await request(server)
      .post("/api/v1/tenants")
      .set("Cookie", owner)
      .send({ name: `Docf ${suffix}`, slug: `docf-${suffix}` })
      .expect(201);
    tenantId = created.body.id as string;

    const vehicle = await request(server)
      .post(`/api/v1/tenants/${tenantId}/vehicles`)
      .set("Cookie", owner)
      .send({
        plateNumber: `DF ${suffix.slice(0, 4)}`,
        emirate: "dubai",
        category: "Sedan",
        make: "Toyota",
        model: "Camry",
        fuelType: "petrol",
        ownership: "leased",
      })
      .expect(201);
    vehicleId = vehicle.body.id as string;

    const file = await prisma.fileObject.create({
      data: {
        tenantId,
        objectKey: `test/${suffix}/a.pdf`,
        fileName: "a.pdf",
        contentType: "application/pdf",
        sizeBytes: 10,
        sha256: "0".repeat(64),
      },
    });
    fileObjectId = file.id;
    const doc = await prisma.document.create({
      data: {
        tenantId,
        subjectType: "vehicle",
        subjectId: vehicleId,
        docType: "vehicle_insurance",
        version: 1,
        expiresOn: new Date(Date.now() + 10 * 86_400_000),
        fileObjectId,
      },
    });
    documentId = doc.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it("rejects scanner callbacks without the shared token", async () => {
    const body = { tenantId, fileObjectId, verdict: "clean" };
    await request(server).post("/api/v1/internal/scan-results").send(body).expect(401);
    await request(server)
      .post("/api/v1/internal/scan-results")
      .set("X-Scanner-Token", "wrong")
      .send(body)
      .expect(401);
  });

  it("records a scan verdict once and then refuses a second one", async () => {
    const body = { tenantId, fileObjectId, verdict: "clean" };
    await request(server)
      .post("/api/v1/internal/scan-results")
      .set("X-Scanner-Token", SCANNER_TOKEN)
      .send(body)
      .expect(200);
    const stored = await prisma.fileObject.findUniqueOrThrow({ where: { id: fileObjectId } });
    expect(stored.scanStatus).toBe("clean");
    expect(stored.scannedAt).not.toBeNull();

    await request(server)
      .post("/api/v1/internal/scan-results")
      .set("X-Scanner-Token", SCANNER_TOKEN)
      .send({ ...body, verdict: "rejected" })
      .expect(409);
  });

  it("validates the callback payload", async () => {
    await request(server)
      .post("/api/v1/internal/scan-results")
      .set("X-Scanner-Token", SCANNER_TOKEN)
      .send({ tenantId, fileObjectId, verdict: "maybe" })
      .expect(400);
  });

  it("the renewal cycle opens one renewal and is idempotent across runs", async () => {
    const service = app.get(DocumentsService);
    await service.runRemindersForAllTenants();
    const first = await prisma.renewal.findMany({ where: { tenantId, documentId } });
    expect(first).toHaveLength(1);
    const reminders = await prisma.renewalReminder.count({
      where: { tenantId, renewalId: first[0]!.id },
    });
    expect(reminders).toBeGreaterThan(0);

    await service.runRemindersForAllTenants();
    const second = await prisma.renewal.findMany({ where: { tenantId, documentId } });
    expect(second).toHaveLength(1);
    expect(
      await prisma.renewalReminder.count({ where: { tenantId, renewalId: first[0]!.id } }),
    ).toBe(reminders);
  });
});
