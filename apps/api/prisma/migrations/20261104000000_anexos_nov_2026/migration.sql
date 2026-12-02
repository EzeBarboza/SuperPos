-- AlterTable
ALTER TABLE "Einvoice" ADD COLUMN     "originSaleId" TEXT,
ADD COLUMN     "refDocType" VARCHAR(2);

-- CreateIndex
CREATE INDEX "Einvoice_originSaleId_idx" ON "Einvoice"("originSaleId");

