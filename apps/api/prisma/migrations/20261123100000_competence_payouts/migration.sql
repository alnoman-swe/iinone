-- AlterTable
ALTER TABLE "User" ADD COLUMN     "auditDayRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "commissionPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "reviewFee" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "iafCodes" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "CertificationBody" ADD COLUMN     "evaluationIntervalMonths" INTEGER NOT NULL DEFAULT 12,
ADD COLUMN     "witnessIntervalMonths" INTEGER NOT NULL DEFAULT 36;

-- CreateTable
CREATE TABLE "IafAllocation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scheme" TEXT NOT NULL,
    "iafCode" INTEGER NOT NULL,
    "function" TEXT NOT NULL DEFAULT 'AUDIT',
    "basis" TEXT NOT NULL DEFAULT '',
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grantedById" TEXT,
    "expiresAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),
    "withdrawnReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "IafAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetenceRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "provider" TEXT NOT NULL DEFAULT '',
    "hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "scheme" TEXT NOT NULL DEFAULT '',
    "iafCode" INTEGER,
    "outcome" TEXT NOT NULL DEFAULT '',
    "rating" INTEGER,
    "assessorId" TEXT,
    "auditEventId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompetenceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Earning" (
    "bodyId" TEXT NOT NULL DEFAULT '',
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "cycleId" TEXT,
    "description" TEXT NOT NULL,
    "qty" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "approvedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "paidReference" TEXT NOT NULL DEFAULT '',
    "voidReason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Earning_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IafAllocation_userId_idx" ON "IafAllocation"("userId");

-- CreateIndex
CREATE INDEX "CompetenceRecord_userId_kind_idx" ON "CompetenceRecord"("userId", "kind");

-- CreateIndex
CREATE INDEX "Earning_bodyId_userId_status_idx" ON "Earning"("bodyId", "userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Earning_bodyId_sourceKey_key" ON "Earning"("bodyId", "sourceKey");

-- AddForeignKey
ALTER TABLE "IafAllocation" ADD CONSTRAINT "IafAllocation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IafAllocation" ADD CONSTRAINT "IafAllocation_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetenceRecord" ADD CONSTRAINT "CompetenceRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetenceRecord" ADD CONSTRAINT "CompetenceRecord_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Earning" ADD CONSTRAINT "Earning_bodyId_fkey" FOREIGN KEY ("bodyId") REFERENCES "CertificationBody"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Earning" ADD CONSTRAINT "Earning_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

