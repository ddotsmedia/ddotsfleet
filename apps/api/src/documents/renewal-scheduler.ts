import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { DocumentsService } from "./documents.service.js";

/** Runs the renewal cycle for all tenants on an interval. Off unless RENEWAL_SCHEDULER_ENABLED=true. */
@Injectable()
export class RenewalScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RenewalScheduler.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly documents: DocumentsService) {}

  onModuleInit(): void {
    if (process.env.RENEWAL_SCHEDULER_ENABLED !== "true") return;
    const intervalMs = Number(process.env.RENEWAL_SCHEDULER_INTERVAL_MS ?? 6 * 60 * 60_000);
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    try {
      const result = await this.documents.runRemindersForAllTenants();
      this.logger.log(`renewal cycle: ${JSON.stringify(result)}`);
    } catch (e) {
      this.logger.error("renewal cycle failed", e instanceof Error ? e.stack : String(e));
    }
  }
}
