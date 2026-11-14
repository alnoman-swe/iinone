-- AlterTable
ALTER TABLE "CertificationBody" ADD COLUMN     "majorNcDays" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "minorNcDays" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN     "proposalValidDays" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "notifyStaff" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX "AuditLog_bodyId_at_idx" ON "AuditLog"("bodyId", "at");

-- CreateIndex
CREATE INDEX "AuditLog_cycleId_at_idx" ON "AuditLog"("cycleId", "at");

-- CreateIndex
CREATE INDEX "CertificationCycle_bodyId_state_idx" ON "CertificationCycle"("bodyId", "state");

-- CreateIndex
CREATE INDEX "CertificationCycle_organizationId_idx" ON "CertificationCycle"("organizationId");

-- CreateIndex
CREATE INDEX "AuditEvent_cycleId_idx" ON "AuditEvent"("cycleId");

-- CreateIndex
CREATE INDEX "Finding_auditEventId_idx" ON "Finding"("auditEventId");

-- CreateIndex
CREATE INDEX "Review_cycleId_idx" ON "Review"("cycleId");
