import { Controller, Get, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { SessionGuard } from "../auth/session.guard.js";
import {
  PermissionsGuard,
  RequirePermissions,
  TenantAccessContext,
  TenantGuard,
} from "../access/access.guards.js";
import type { TenantAccess } from "../access/access.service.js";
import { parseInput } from "../common/validation.js";
import { ExportsService } from "./exports.service.js";
import { expenseExportSchema, vehicleExportSchema } from "./exports.schemas.js";

@Controller("tenants/:tenantId/exports")
@UseGuards(SessionGuard, TenantGuard, PermissionsGuard)
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  @Get("expenses")
  @RequirePermissions("expense:read")
  async expenses(
    @TenantAccessContext() access: TenantAccess,
    @Query() query: Record<string, unknown>,
    @Res() res: Response,
  ) {
    const file = await this.exports.expenses(access, parseInput(expenseExportSchema, query));
    send(res, file, `expenses-${new Date().toISOString().slice(0, 10)}`);
  }

  @Get("vehicles")
  @RequirePermissions("vehicle:read")
  async vehicles(
    @TenantAccessContext() access: TenantAccess,
    @Query() query: Record<string, unknown>,
    @Res() res: Response,
  ) {
    const file = await this.exports.vehicles(access, parseInput(vehicleExportSchema, query));
    send(res, file, `vehicles-${new Date().toISOString().slice(0, 10)}`);
  }
}

function send(
  res: Response,
  file: { body: Buffer; contentType: string; extension: string },
  baseName: string,
): void {
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${baseName}.${file.extension}"`);
  res.setHeader("Cache-Control", "no-store");
  res.status(200).send(file.body);
}
