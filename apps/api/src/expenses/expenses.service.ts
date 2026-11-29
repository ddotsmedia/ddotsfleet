import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { assertActsForDriver } from "../access/driver-scope.js";
import type { TenantAccess } from "../access/access.service.js";
import type { CreateExpenseInput, ListExpensesQuery } from "./expenses.schemas.js";

const EXPENSE_SELECT = {
  id: true,
  vehicleId: true,
  tripId: true,
  jobId: true,
  category: true,
  expenseOn: true,
  amount: true,
  taxAmount: true,
  currency: true,
  litres: true,
  unitPrice: true,
  odometer: true,
  vendorName: true,
  note: true,
  clientRef: true,
  recordedBy: true,
  createdAt: true,
} as const;

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(tenantId: string, query: ListExpensesQuery) {
    return this.prisma.expense.findMany({
      where: {
        tenantId,
        vehicleId: query.vehicleId,
        category: query.category,
        expenseOn: {
          gte: query.from ? new Date(query.from) : undefined,
          lte: query.to ? new Date(query.to) : undefined,
        },
      },
      orderBy: [{ expenseOn: "desc" }, { id: "desc" }],
      take: query.limit,
      select: EXPENSE_SELECT,
    });
  }

  async get(tenantId: string, expenseId: string) {
    const expense = await this.prisma.expense.findFirst({
      where: { id: expenseId, tenantId },
      select: EXPENSE_SELECT,
    });
    if (!expense) throw new NotFoundException("expense_not_found");
    return expense;
  }

  /** Idempotent on (tenant, clientRef): a replay returns the stored entry unchanged. */
  async create(access: TenantAccess, input: CreateExpenseInput) {
    const tenantId = access.tenantId;
    const replay = await this.findByClientRef(tenantId, input.clientRef);
    if (replay) return replay;

    const vehicle = await this.prisma.vehicle.findFirst({
      where: { id: input.vehicleId, tenantId },
      select: { id: true },
    });
    if (!vehicle) throw new NotFoundException("vehicle_not_found");

    if (input.tripId) {
      const trip = await this.prisma.trip.findFirst({
        where: { id: input.tripId, tenantId },
        select: { vehicleId: true, driverId: true },
      });
      if (!trip) throw new NotFoundException("trip_not_found");
      if (trip.vehicleId !== input.vehicleId) throw new ConflictException("trip_vehicle_mismatch");
      await assertActsForDriver(this.prisma, access, trip.driverId);
    }

    if (input.jobId) {
      const job = await this.prisma.dispatchJob.findFirst({
        where: { id: input.jobId, tenantId },
        select: { vehicleId: true, driverId: true },
      });
      if (!job) throw new NotFoundException("job_not_found");
      if (job.vehicleId !== input.vehicleId) throw new ConflictException("job_vehicle_mismatch");
      await assertActsForDriver(this.prisma, access, job.driverId);
    }

    if (!input.tripId && !input.jobId && !access.permissions.has("expense:read")) {
      throw new ForbiddenException("expense_link_required");
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const expense = await tx.expense.create({
          data: {
            tenantId,
            vehicleId: input.vehicleId,
            tripId: input.tripId,
            jobId: input.jobId,
            category: input.category,
            expenseOn: new Date(input.expenseOn),
            amount: input.amount,
            taxAmount: input.taxAmount,
            currency: input.currency,
            litres: input.litres,
            unitPrice: input.unitPrice,
            odometer: input.odometer,
            vendorName: input.vendorName,
            note: input.note,
            clientRef: input.clientRef,
            recordedBy: access.userId,
          },
          select: EXPENSE_SELECT,
        });
        await this.audit.record(tx, {
          tenantId,
          actorUserId: access.userId,
          entityType: "expense",
          entityId: expense.id,
          action: "create",
          changes: {
            vehicleId: { to: input.vehicleId },
            category: { to: input.category },
            amount: { to: input.amount },
          },
        });
        return expense;
      });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") {
        const raced = await this.findByClientRef(tenantId, input.clientRef);
        if (raced) return raced;
      }
      throw e;
    }
  }

  private findByClientRef(tenantId: string, clientRef: string) {
    return this.prisma.expense.findFirst({
      where: { tenantId, clientRef },
      select: EXPENSE_SELECT,
    });
  }
}
