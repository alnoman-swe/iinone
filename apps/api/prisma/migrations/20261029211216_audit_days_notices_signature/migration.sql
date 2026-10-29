-- AlterTable
ALTER TABLE "Proposal" ADD COLUMN     "signature" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "signerIp" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "signerName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "signerTitle" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "AuditDay" (
    "id" TEXT NOT NULL,
    "auditEventId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "siteId" TEXT,
    "days" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditReminder" (
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "emailId" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditDay_auditEventId_date_idx" ON "AuditDay"("auditEventId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AuditReminder_cycleId_step_key" ON "AuditReminder"("cycleId", "step");

-- AddForeignKey
ALTER TABLE "AuditDay" ADD CONSTRAINT "AuditDay_auditEventId_fkey" FOREIGN KEY ("auditEventId") REFERENCES "AuditEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditDay" ADD CONSTRAINT "AuditDay_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditReminder" ADD CONSTRAINT "AuditReminder_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "CertificationCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

