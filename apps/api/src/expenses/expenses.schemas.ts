import { z } from "zod";

const ref = z.string().trim().min(1).max(100);
const day = z.iso.date();
const limit = z.coerce.number().int().min(1).max(100).default(50);
const text = (max: number) => z.string().trim().min(1).max(max);
const money = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, "invalid_amount");
const quantity = z.string().regex(/^\d{1,15}(\.\d{1,3})?$/, "invalid_quantity");
const category = z.enum(["fuel", "toll", "parking", "fine", "repair", "other"]);

export const createExpenseSchema = z
  .object({
    clientRef: ref,
    vehicleId: z.uuid(),
    tripId: z.uuid().optional(),
    jobId: z.uuid().optional(),
    category,
    expenseOn: day,
    amount: money,
    taxAmount: money.default("0"),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .default("AED"),
    litres: quantity.optional(),
    unitPrice: quantity.optional(),
    odometer: z.number().int().min(0).max(10_000_000).optional(),
    vendorName: text(200).optional(),
    note: text(500).optional(),
  })
  .refine((e) => e.category !== "fuel" || (e.litres !== undefined && e.unitPrice !== undefined), {
    message: "fuel_details_required",
  });

export const listExpensesSchema = z.object({
  vehicleId: z.uuid().optional(),
  category: category.optional(),
  from: day.optional(),
  to: day.optional(),
  limit,
});

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type ListExpensesQuery = z.infer<typeof listExpensesSchema>;
