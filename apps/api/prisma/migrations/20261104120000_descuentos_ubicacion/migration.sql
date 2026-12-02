-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "canton" VARCHAR(2),
ADD COLUMN     "district" VARCHAR(2),
ADD COLUMN     "province" VARCHAR(1);

-- AlterTable
ALTER TABLE "SaleLine" ADD COLUMN     "discountCode" VARCHAR(2);

