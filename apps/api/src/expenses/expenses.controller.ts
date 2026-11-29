import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { SessionGuard } from "../auth/session.guard.js";
import {
  PermissionsGuard,
  RequirePermissions,
  TenantAccessContext,
  TenantGuard,
} from "../access/access.guards.js";
import type { TenantAccess } from "../access/access.service.js";
import { parseInput } from "../common/validation.js";
import { ExpensesService } from "./expenses.service.js";
import { createExpenseSchema, listExpensesSchema } from "./expenses.schemas.js";

const idSchema = z.uuid();

@Controller("tenants/:tenantId/expenses")
@UseGuards(SessionGuard, TenantGuard, PermissionsGuard)
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  @RequirePermissions("expense:read")
  async list(@TenantAccessContext() access: TenantAccess, @Query() query: Record<string, unknown>) {
    return {
      items: await this.expenses.list(access.tenantId, parseInput(listExpensesSchema, query)),
    };
  }

  @Get(":expenseId")
  @RequirePermissions("expense:read")
  async get(@TenantAccessContext() access: TenantAccess, @Param("expenseId") expenseId: string) {
    return this.expenses.get(access.tenantId, parseInput(idSchema, expenseId));
  }

  /** Drivers (expense:write) may record only for trips or jobs they run; see ExpensesService.create. */
  @Post()
  @RequirePermissions("expense:write")
  async create(@TenantAccessContext() access: TenantAccess, @Body() body: unknown) {
    return this.expenses.create(access, parseInput(createExpenseSchema, body));
  }
}
