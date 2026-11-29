import { Module } from "@nestjs/common";
import { AccessModule } from "./access/access.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { DocumentsModule } from "./documents/documents.module.js";
import { DriversModule } from "./drivers/drivers.module.js";
import { OperationsModule } from "./operations/operations.module.js";
import { DispatchModule } from "./dispatch/dispatch.module.js";
import { ExpensesModule } from "./expenses/expenses.module.js";
import { ExportsModule } from "./exports/exports.module.js";
import { MaintenanceModule } from "./maintenance/maintenance.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthModule } from "./health/health.module.js";
import { TenantsModule } from "./tenants/tenants.module.js";
import { VehiclesModule } from "./vehicles/vehicles.module.js";

@Module({
  imports: [
    DatabaseModule,
    HealthModule,
    AuthModule,
    AccessModule,
    TenantsModule,
    VehiclesModule,
    DriversModule,
    OperationsModule,
    DispatchModule,
    ExpensesModule,
    ExportsModule,
    DocumentsModule,
    MaintenanceModule,
  ],
})
export class AppModule {}
