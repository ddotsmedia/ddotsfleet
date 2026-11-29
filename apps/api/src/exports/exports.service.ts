import { Injectable, UnprocessableEntityException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import type { TenantAccess } from "../access/access.service.js";
import { toCsv, toPdf, toXlsx, type ExportColumn } from "./tabular.js";
import {
  MAX_EXPORT_ROWS,
  type ExpenseExportQuery,
  type VehicleExportQuery,
} from "./exports.schemas.js";

interface ExportFile {
  body: Buffer;
  contentType: string;
  extension: string;
}

const EXPENSE_COLUMNS: ExportColumn<ExpenseRow>[] = [
  { header: "Date", value: (r) => r.expenseOn.toISOString().slice(0, 10) },
  { header: "Vehicle plate", value: (r) => r.vehicle.plateNumber },
  { header: "Category", value: (r) => r.category },
  { header: "Vendor", value: (r) => r.vendorName },
  { header: "Amount", value: (r) => r.amount.toFixed(2) },
  { header: "Tax", value: (r) => r.taxAmount.toFixed(2) },
  { header: "Currency", value: (r) => r.currency },
  { header: "Litres", value: (r) => r.litres?.toFixed(3) },
  { header: "Unit price", value: (r) => r.unitPrice?.toFixed(3) },
  { header: "Odometer", value: (r) => r.odometer },
  { header: "Note", value: (r) => r.note },
];

const VEHICLE_COLUMNS: ExportColumn<VehicleRow>[] = [
  { header: "Plate", value: (r) => r.plateNumber },
  { header: "Fleet code", value: (r) => r.fleetCode },
  { header: "Emirate", value: (r) => r.emirate },
  { header: "Category", value: (r) => r.category },
  { header: "Make", value: (r) => r.make },
  { header: "Model", value: (r) => r.model },
  { header: "Year", value: (r) => r.year },
  { header: "Fuel", value: (r) => r.fuelType },
  { header: "Ownership", value: (r) => r.ownership },
  { header: "Status", value: (r) => r.status },
];

/** Prisma Decimal exposes toFixed; plain strings are not used here. */
type Decimalish = { toFixed(dp: number): string };

type ExpenseRow = {
  expenseOn: Date;
  category: string;
  vendorName: string | null;
  amount: Decimalish;
  taxAmount: Decimalish;
  currency: string;
  litres: Decimalish | null;
  unitPrice: Decimalish | null;
  odometer: number | null;
  note: string | null;
  vehicle: { plateNumber: string };
};

type VehicleRow = {
  plateNumber: string;
  fleetCode: string | null;
  emirate: string;
  category: string;
  make: string;
  model: string;
  year: number | null;
  fuelType: string;
  ownership: string;
  status: string;
};

@Injectable()
export class ExportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async expenses(access: TenantAccess, query: ExpenseExportQuery): Promise<ExportFile> {
    const rows = await this.prisma.expense.findMany({
      where: {
        tenantId: access.tenantId,
        vehicleId: query.vehicleId,
        category: query.category,
        expenseOn: {
          gte: query.from ? new Date(query.from) : undefined,
          lte: query.to ? new Date(query.to) : undefined,
        },
      },
      orderBy: [{ expenseOn: "desc" }, { id: "desc" }],
      take: MAX_EXPORT_ROWS + 1,
      select: { ...EXPENSE_SELECT_FIELDS, vehicle: { select: { plateNumber: true } } },
    });
    this.assertSize(rows.length);
    const file = await this.render(query.format, "Expense ledger", EXPENSE_COLUMNS, rows);
    await this.recordExport(access, "export_expenses", query.format, rows.length);
    return file;
  }

  async vehicles(access: TenantAccess, query: VehicleExportQuery): Promise<ExportFile> {
    const rows = await this.prisma.vehicle.findMany({
      where: { tenantId: access.tenantId, ...(query.status ? { status: query.status } : {}) },
      orderBy: { id: "asc" },
      take: MAX_EXPORT_ROWS + 1,
      select: {
        plateNumber: true,
        fleetCode: true,
        emirate: true,
        category: true,
        make: true,
        model: true,
        year: true,
        fuelType: true,
        ownership: true,
        status: true,
      },
    });
    this.assertSize(rows.length);
    const file = await this.render(query.format, "Vehicles", VEHICLE_COLUMNS, rows);
    await this.recordExport(access, "export_vehicles", query.format, rows.length);
    return file;
  }

  private assertSize(count: number): void {
    if (count > MAX_EXPORT_ROWS) throw new UnprocessableEntityException("export_too_large");
  }

  private async render<T>(
    format: "csv" | "xlsx" | "pdf",
    title: string,
    columns: ExportColumn<T>[],
    rows: T[],
  ): Promise<ExportFile> {
    if (format === "csv") {
      return {
        body: toCsv(columns, rows),
        contentType: "text/csv; charset=utf-8",
        extension: "csv",
      };
    }
    if (format === "xlsx") {
      return {
        body: await toXlsx(title, columns, rows),
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        extension: "xlsx",
      };
    }
    return {
      body: await toPdf(title, columns, rows),
      contentType: "application/pdf",
      extension: "pdf",
    };
  }

  private async recordExport(access: TenantAccess, action: string, format: string, rows: number) {
    await this.prisma.$transaction(async (tx) => {
      await this.audit.record(tx, {
        tenantId: access.tenantId,
        actorUserId: access.userId,
        entityType: "export",
        entityId: access.tenantId,
        action,
        changes: { format: { to: format }, rows: { to: rows } },
      });
    });
  }
}

const EXPENSE_SELECT_FIELDS = {
  expenseOn: true,
  category: true,
  vendorName: true,
  amount: true,
  taxAmount: true,
  currency: true,
  litres: true,
  unitPrice: true,
  odometer: true,
  note: true,
} as const;
