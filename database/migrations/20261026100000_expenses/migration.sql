-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('fuel', 'toll', 'parking', 'fine', 'repair', 'other');

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "trip_id" UUID,
    "job_id" UUID,
    "category" "ExpenseCategory" NOT NULL,
    "expense_on" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "tax_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'AED',
    "litres" DECIMAL(18,3),
    "unit_price" DECIMAL(18,3),
    "odometer" INTEGER,
    "vendor_name" TEXT,
    "note" TEXT,
    "client_ref" TEXT NOT NULL,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expenses_tenant_id_client_ref_key" ON "expenses"("tenant_id", "client_ref");
CREATE INDEX "expenses_tenant_id_vehicle_id_expense_on_idx" ON "expenses"("tenant_id", "vehicle_id", "expense_on");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_vehicle_id_tenant_id_fkey" FOREIGN KEY ("vehicle_id", "tenant_id") REFERENCES "vehicles"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_trip_id_tenant_id_fkey" FOREIGN KEY ("trip_id", "tenant_id") REFERENCES "trips"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_job_id_tenant_id_fkey" FOREIGN KEY ("job_id", "tenant_id") REFERENCES "dispatch_jobs"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;
