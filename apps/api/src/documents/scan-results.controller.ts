import {
  Body,
  ConflictException,
  Controller,
  Headers,
  HttpCode,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { parseInput } from "../common/validation.js";
import { DocumentsService } from "./documents.service.js";

const scanResultSchema = z.object({
  tenantId: z.uuid(),
  fileObjectId: z.uuid(),
  verdict: z.enum(["clean", "rejected"]),
});

/** Called by the malware scanner worker with a shared secret. Not a user route; keep it off the public proxy. */
@Controller("internal/scan-results")
export class ScanResultsController {
  constructor(private readonly documents: DocumentsService) {}

  @Post()
  @HttpCode(200)
  async record(@Headers("x-scanner-token") token: string | undefined, @Body() body: unknown) {
    if (!scannerTokenMatches(token)) throw new UnauthorizedException("scanner_auth");
    const input = parseInput(scanResultSchema, body);
    const recorded = await this.documents.recordScanResult(
      input.tenantId,
      input.fileObjectId,
      input.verdict,
    );
    if (!recorded) throw new ConflictException("scan_not_pending");
    return { status: "recorded", verdict: input.verdict };
  }
}

function scannerTokenMatches(token: string | undefined): boolean {
  const expected = process.env.SCANNER_TOKEN;
  if (!expected || expected.length < 32 || !token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
