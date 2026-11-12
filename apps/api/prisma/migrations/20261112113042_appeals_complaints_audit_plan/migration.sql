-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "planAgreedAt" TIMESTAMP(3),
ADD COLUMN     "planAgreedBy" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "planAgreement" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "planObjectedAt" TIMESTAMP(3),
ADD COLUMN     "planObjection" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "planSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "caseId" TEXT;

-- CreateTable
CREATE TABLE "Case" (
    "bodyId" TEXT NOT NULL DEFAULT '',
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "channel" TEXT NOT NULL DEFAULT 'STAFF',
    "organizationId" TEXT,
    "cycleId" TEXT,
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "raisedByName" TEXT NOT NULL,
    "raisedByEmail" TEXT NOT NULL DEFAULT '',
    "raisedByUserId" TEXT,
    "aboutClient" BOOLEAN NOT NULL DEFAULT false,
    "subjectUserId" TEXT,
    "handlerId" TEXT,
    "investigation" TEXT NOT NULL DEFAULT '',
    "outcome" TEXT NOT NULL DEFAULT '',
    "decision" TEXT NOT NULL DEFAULT '',
    "correctiveAction" TEXT NOT NULL DEFAULT '',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "referredToClientAt" TIMESTAMP(3),
    "publicDisclosure" TEXT NOT NULL DEFAULT '',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "Case_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Case_cycleId_idx" ON "Case"("cycleId");

-- CreateIndex
CREATE UNIQUE INDEX "Case_bodyId_reference_key" ON "Case"("bodyId", "reference");

-- AddForeignKey
ALTER TABLE "Case" ADD CONSTRAINT "Case_bodyId_fkey" FOREIGN KEY ("bodyId") REFERENCES "CertificationBody"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Case" ADD CONSTRAINT "Case_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Case" ADD CONSTRAINT "Case_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "CertificationCycle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Case" ADD CONSTRAINT "Case_handlerId_fkey" FOREIGN KEY ("handlerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Case" ADD CONSTRAINT "Case_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
