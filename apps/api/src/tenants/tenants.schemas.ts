import { z } from "zod";

export const listMembersSchema = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ListMembersQuery = z.output<typeof listMembersSchema>;
