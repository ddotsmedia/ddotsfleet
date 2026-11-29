import { z } from "zod";
import { VehicleStatus } from "../generated/prisma/client.js";

const day = z.iso.date();

export const expenseExportSchema = z.object({
  vehicleId: z.uuid().optional(),
  category: z.enum(["fuel", "toll", "parking", "fine", "repair", "other"]).optional(),
  from: day.optional(),
  to: day.optional(),
  format: z.enum(["csv", "xlsx", "pdf"]).default("csv"),
});

export const vehicleExportSchema = z.object({
  status: z.enum(VehicleStatus).optional(),
  format: z.enum(["csv", "xlsx"]).default("csv"),
});

export const MAX_EXPORT_ROWS = 5000;

export type ExpenseExportQuery = z.output<typeof expenseExportSchema>;
export type VehicleExportQuery = z.output<typeof vehicleExportSchema>;
