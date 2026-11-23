import { pathToFileURL } from "node:url";
import { bootstrapBody, prisma, rawPrisma, withBody } from "./db.js";
import { hashPassword } from "@iinone/core/auth";
import { APPLICATION_FORM, AUDIT_REPORT_FORM } from "@iinone/core/forms";
import { computeAudit } from "@iinone/core/manday";
import { computeFees, type FeeInput, type FeeSchedule } from "@iinone/core/manday/fees";
import type { AuditInput } from "@iinone/core/manday/types";
import { DEFAULT_WINDOWS } from "@iinone/core/booking";
import { civilIn, instantOf } from "@iinone/core/timezone";
import { creditNoteFrom, draftsFromSchedule, dueDateFrom, totals } from "@iinone/core/invoice";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Where this certification body keeps its office, and therefore its clock. */
const BODY_ZONE = "Asia/Dhaka";

const FEES: FeeInput = {
  currency: "USD",
  dayRate: 550,
  travelDaysPerVisit: 1,
  travelDayRate: 275,
  expensesPerVisit: 400,
  annualFee: 350,
  applicationFee: 300,
  certificateFee: 250,
  annualIncreasePercent: 4,
};

async function reset() {
  // Order matters: children first. Unscoped: there is no tenant yet.
  const prisma = rawPrisma;
  await prisma.session.deleteMany();
  await prisma.authToken.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.earning.deleteMany();
  await prisma.competenceRecord.deleteMany();
  await prisma.iafAllocation.deleteMany();
  await prisma.case.deleteMany();
  await prisma.document.deleteMany();
  await prisma.risk.deleteMany();
  await prisma.certificate.deleteMany();
  await prisma.review.deleteMany();
  await prisma.finding.deleteMany();
  await prisma.auditTeamMember.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.reminder.deleteMany();
  await prisma.emailMessage.deleteMany();
  await prisma.paymentIntent.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.invoiceLine.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.proposal.deleteMany();
  await prisma.apr.deleteMany();
  await prisma.formRecord.deleteMany();
  await prisma.appointment.deleteMany();
  await prisma.bookingLink.deleteMany();
  await prisma.certificationCycle.deleteMany();
  await prisma.pipelineStage.deleteMany();
  await prisma.formTemplate.deleteMany();
  await prisma.site.deleteMany();
  await prisma.impartialityDeclaration.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.user.deleteMany();
  await prisma.schemeTableConfig.deleteMany();
  await prisma.certificationBody.deleteMany();
}

/**
 * Billing history for the two demo cycles.
 *
 * Deliberately not a clean sheet: one settled, one part paid, one badly overdue
 * and one corrected by a credit note. The receivables register and the ageing
 * table are only worth looking at when they have something wrong to show.
 *
 * `plan` says what to do with each fee-schedule row, in order: how much of it
 * has been paid, and how long ago it was issued.
 */
async function seedInvoices(
  cycleId: string,
  proposalId: string,
  fees: FeeSchedule,
  plan: { issuedDaysAgo: number; paidFraction: number; credit?: boolean }[],
) {
  const drafts = draftsFromSchedule(fees, 15, "VAT");
  const today = Date.now();
  let seq = (await prisma.invoice.count({ where: { kind: "INVOICE" } })) + 1;
  let creditSeq = (await prisma.invoice.count({ where: { kind: "CREDIT_NOTE" } })) + 1;

  for (const [i, draft] of drafts.entries()) {
    const step = plan[i];
    const issueDate = step ? new Date(today - step.issuedDaysAgo * 86_400_000) : null;

    const invoice = await prisma.invoice.create({
      data: {
        cycleId,
        proposalId,
        title: draft.title,
        currency: draft.currency,
        fxBase: draft.currency,
        defaultTaxRate: 15,
        scheduleYear: draft.scheduleYear,
        scheduleStage: draft.scheduleStage,
        // Rows the plan does not reach stay as drafts, which is the true state
        // of a fee schedule whose later years have not been billed yet.
        ...(issueDate
          ? {
              status: "ISSUED",
              number: `GRS/INV/${issueDate.getUTCFullYear()}/${String(seq++).padStart(4, "0")}`,
              issueDate,
              dueDate: dueDateFrom(issueDate),
            }
          : {}),
        lines: { create: draft.lines },
      },
      include: { lines: true },
    });

    if (!step || !issueDate) continue;

    const t = totals(invoice.lines, [], 1);
    if (step.paidFraction > 0) {
      await prisma.payment.create({
        data: {
          invoiceId: invoice.id,
          amount: Math.round(t.total * step.paidFraction * 100) / 100,
          method: "BANK_TRANSFER",
          reference: `TT-${invoice.number?.slice(-4)}`,
          receivedAt: new Date(issueDate.getTime() + 12 * 86_400_000),
        },
      });
    }

    if (step.credit) {
      const note = creditNoteFrom(invoice, invoice.lines);
      const creditDate = new Date(issueDate.getTime() + 20 * 86_400_000);
      const creditTotal = Math.abs(totals(note.lines).total);
      await prisma.invoice.create({
        data: {
          cycleId,
          kind: "CREDIT_NOTE",
          creditsInvoiceId: invoice.id,
          status: "ISSUED",
          number: `GRS/CN/${creditDate.getUTCFullYear()}/${String(creditSeq++).padStart(4, "0")}`,
          issueDate: creditDate,
          title: note.title,
          currency: note.currency,
          fxBase: note.currency,
          defaultTaxRate: 15,
          notes: "Travel was charged twice on the original invoice.",
          lines: { create: note.lines },
        },
      });

      // Same offset the issueInvoice action posts, so the seeded data and the
      // live code path agree about what a credited invoice looks like.
      await prisma.payment.create({
        data: {
          invoiceId: invoice.id,
          amount: Math.min(creditTotal, totals(invoice.lines, [], 1).total),
          method: "OFFSET",
          reference: `GRS/CN/${creditDate.getUTCFullYear()}/${String(creditSeq - 1).padStart(4, "0")}`,
          receivedAt: creditDate,
        },
      });
    }

    await prisma.emailMessage.create({
      data: {
        invoiceId: invoice.id,
        to: "accounts@example.test",
        kind: "INVOICE",
        subject: `Invoice ${invoice.number} from GRS Certification`,
        bodyHtml: "<p>Seeded outbox entry.</p>",
        status: "PENDING",
        error: "No transport configured (RESEND_API_KEY unset). Recorded, not sent.",
      },
    });
  }
}

async function main() {
  await reset();

  // The certification body itself. Deliberately seeded with three of the six
  // duration tables still unverified, so the warning the calculation raises is
  // visible in the demo rather than something you have to break to see.
  const body = await rawPrisma.certificationBody.create({
    data: {
      slug: "grs",
      legalName: "Global Registrar Services Ltd",
      tradingName: "GRS Certification",
      address: "Level 8, Bay Tower\n72 Gulshan Avenue\nDhaka 1212",
      country: "Bangladesh",
      timeZone: BODY_ZONE,
      website: "https://grs.example",
      email: "certification@grs.example",
      phone: "+880 2 5566 7788",
      companyRegNo: "C-118842/2014",
      taxRegNo: "BIN 004471829-0203",
      accreditationBody: "UKAS",
      accreditationNo: "0142",
      baseCurrency: "USD",
      invoicePrefix: "GRS-",
      paymentTermsDays: 30,
      remitTo: "Standard Chartered Bank, Dhaka\nAccount 01-2277431-01\nSWIFT SCBLBDDX",
      dayRate: 550,
      travelDayRate: 275,
      travelDaysPerVisit: 1,
      expensesPerVisit: 400,
      annualFee: 350,
      applicationFee: 300,
      certificateFee: 250,
      annualIncreasePercent: 4,
    },
  });

  await bootstrapBody(body.id);
  await withBody(body.id, () => seedDemo(body.id));
}

/** Every demo row, inside the body's own scope. Every person's password is "password". */
async function seedDemo(bodyId: string) {
  const PW = await hashPassword("password");
  const stages = await prisma.pipelineStage.findMany();
  const stageByName = new Map(stages.map((s) => [s.name, s]));
  const stageId = (name: string) => stageByName.get(name)!.id;

  const users = await Promise.all(
    [
      { name: "Sara Ahmed", email: "sara@grs.example", roles: "SALES", commissionPercent: 5 },
      { name: "Imran Hossain", email: "imran@grs.example", roles: "APP_REVIEWER,ADMIN" },
      { name: "Farhana Rahman", email: "farhana@grs.example", roles: "SCHEME_MANAGER,APP_REVIEWER" },
      { name: "Kamal Uddin", email: "kamal@grs.example", roles: "AUDITOR", competences: "ISO9001,ISO14001,ISO22000,ISO27001", auditDayRate: 250 },
      // Working out of the London office: her diary reads in her own clock.
      { name: "Nadia Islam", email: "nadia@grs.example", roles: "AUDITOR", timeZone: "Europe/London", competences: "ISO9001,ISO22000,ISO27001,ISO45001", auditDayRate: 220 },
      { name: "Tanvir Chowdhury", email: "tanvir@grs.example", roles: "TECHNICAL_REVIEWER", reviewFee: 120 },
      { name: "Rashed Karim", email: "rashed@grs.example", roles: "DECISION_MAKER" },
    ].map((data) => prisma.user.create({ data: { ...data, passwordHash: PW } })),
  );
  const [sara, imran, farhana, kamal, nadia, tanvir, rashed] = users;
  await seedCompetence({ farhana, kamal, nadia, tanvir, rashed });

  // Three signed off, three not: the QMS and EMS tables have been checked
  // against a controlled copy, ISO 45001 carries a deliberate deviation that
  // withdrew its sign-off, and the rest still raise the unverified warning.
  await Promise.all(
    [
      { scheme: "ISO9001", controlledCopy: "IAF MD 5:2019 iss.4", verified: true },
      { scheme: "ISO14001", controlledCopy: "IAF MD 5:2019 iss.4", verified: true },
      { scheme: "ISO27001", controlledCopy: "IAF MD 5:2019 iss.4 / ISO 27006", verified: true },
    ].map(({ scheme, controlledCopy, verified }) =>
      prisma.schemeTableConfig.create({
        data: {
          scheme,
          controlledCopy,
          verifiedById: verified ? farhana.id : null,
          verifiedAt: verified ? new Date("2026-02-11T09:00:00Z") : null,
        },
      }),
    ),
  );

  const meghna = await prisma.organization.create({
    data: {
      name: "Meghna Textiles Ltd",
      country: "Bangladesh",
      address: "Plot 42, Savar EPZ, Dhaka",
      sector: "Textile manufacturing",
      naceCode: "13.20",
      iafCodes: "4",
      contactName: "Anwar Kabir",
      contactEmail: "anwar@meghnatex.example",
      contactPhone: "+880 2 555 0140",
      sites: {
        create: [
          { name: "Savar head office & mill", employees: 640, isHeadOffice: true },
          { name: "Gazipur dyeing unit", employees: 180 },
          { name: "Narayanganj finishing unit", employees: 95 },
        ],
      },
    },
  });

  await prisma.certificationCycle.create({
    data: {
      reference: "GRS-2026-0031",
      organizationId: meghna.id,
      state: "LEAD",
      ownerId: sara.id,
      source: "Referral from existing client",
      estimatedValue: 24000,
      stageId: stageId("Quote discussed"),
      stageEnteredAt: d("2026-08-14"),
      nextAction: "Call Anwar to confirm the Gazipur headcount before quoting",
      nextActionAt: d("2026-08-26"),
      schemes: JSON.stringify([{ scheme: "ISO9001" }, { scheme: "ISO14001" }]),
      scopeStatement: "Manufacture of knitted fabric and garments.",
      auditLogs: {
        create: { bodyId, actorId: sara.id, action: "Lead created", toState: "LEAD" },
      },
    },
  });

  const bengal = await prisma.organization.create({
    data: {
      name: "Bengal Agro Foods Ltd",
      country: "Bangladesh",
      address: "Bhaluka Industrial Area, Mymensingh",
      sector: "Food processing",
      naceCode: "10.39",
      iafCodes: "3",
      contactName: "Shirin Akter",
      contactEmail: "shirin@bengalagro.example",
      contactPhone: "+880 2 555 0188",
      sites: {
        create: [
          { name: "Bhaluka processing plant", employees: 210, isHeadOffice: true },
          { name: "Cold store, Mymensingh", employees: 24 },
        ],
      },
    },
  });
  const bengalSites = await prisma.site.findMany({ where: { organizationId: bengal.id } });

  const bengalInput: AuditInput = {
    schemes: [{ scheme: "ISO9001" }, { scheme: "ISO22000", haccpStudies: 3 }],
    sites: bengalSites.map((s) => ({
      id: s.id,
      name: s.name,
      employees: s.employees,
      isHeadOffice: s.isHeadOffice,
    })),
    shifts: { count: 2, identical: false },
    adjustments: ["REGULATED", "PRIOR_KNOWLEDGE"],
    integrated: true,
    integrationPercent: 20,
  };
  const bengalDerivation = computeAudit(bengalInput);

  const bengalCycle = await prisma.certificationCycle.create({
    data: {
      reference: "GRS-2025-0114",
      organizationId: bengal.id,
      state: "STAGE2",
      ownerId: sara.id,
      source: "Inbound enquiry",
      estimatedValue: 31000,
      stageId: stageId("Converted"),
      stageEnteredAt: d("2026-08-05"),
      schemes: JSON.stringify(bengalInput.schemes),
      scopeStatement:
        "Processing and packing of ready-to-eat frozen vegetable and pulse products.",
      forms: {
        create: {
          templateKey: "application",
          templateVersion: APPLICATION_FORM.version,
          title: "Application for Certification",
          submittedAt: d("2026-03-02"),
          submittedBy: "Shirin Akter",
          schemaSnapshot: JSON.stringify(APPLICATION_FORM),
          data: JSON.stringify({
            legalName: "Bengal Agro Foods Ltd",
            registrationNo: "C-99183/2011",
            legalStatus: "Limited company",
            address: "Bhaluka Industrial Area, Mymensingh",
            country: "Bangladesh",
            contactName: "Shirin Akter",
            contactPosition: "Head of Quality",
            contactEmail: "shirin@bengalagro.example",
            contactPhone: "+880 2 555 0188",
            standards: ["ISO9001", "ISO22000"],
            integrated: "Yes",
            scopeStatement:
              "Processing and packing of ready-to-eat frozen vegetable and pulse products.",
            naceCode: "10.39",
            products: "Frozen vegetables, pulse-based ready meals",
            processes: "Intake, washing, blanching, freezing, packing, cold storage, despatch",
            hasExclusions: "No",
            designInScope: "Yes",
            totalEmployees: 260,
            effectiveEmployees: 234,
            siteCount: 2,
            shiftCount: 2,
            shiftsIdentical: "No",
            systemSince: "2023-01-10",
            documented: "Yes",
            internalAuditDone: "Yes",
            managementReviewDone: "Yes",
            previouslyCertified: "No",
            consultancyUsed: "Yes",
            consultantName: "SafeFood Consulting BD",
            haccpStudies: 3,
            foodCategories: "C-I Processing of perishable plant products",
            legislation: "Bangladesh Food Safety Act 2013; BSTI mandatory standards",
            enforcementAction: "No",
            hasOutsourced: "Yes",
            outsourcedList: "Pest control — Prime Hygiene Ltd; laboratory testing — BCSIR",
            outsourcedControl: "Approved supplier list, annual performance review, contract KPIs",
            workingLanguage: "Bangla",
            interpreterNeeded: "No",
            remotePossible: "Yes",
            preferredStart: "2026-05-01",
            acceptsRules: true,
            acceptsWitness: true,
            signatoryName: "Shirin Akter",
            signatoryPosition: "Head of Quality",
            signatureDate: "2026-03-02",
          }),
        },
      },
      aprs: {
        create: {
          version: 1,
          status: "APPROVED",
          input: JSON.stringify(bengalInput),
          derivation: JSON.stringify(bengalDerivation),
          feeInput: JSON.stringify(FEES),
          approvedById: farhana.id,
          approvedAt: d("2026-03-18"),
        },
      },
      risks: {
        create: [
          {
            category: "IMPARTIALITY",
            description:
              "Applicant used SafeFood Consulting BD to build the system. No GRS personnel are connected to that consultancy.",
            likelihood: 2,
            impact: 4,
            treatment:
              "Audit team screened against consultancy staff list; declaration signed by team leader.",
            status: "TREATED",
          },
          {
            category: "TECHNICAL",
            description: "Food chain category C-I requires a qualified food safety auditor.",
            likelihood: 2,
            impact: 3,
            treatment: "Team leader holds ISO 22000 lead auditor and C-I sector competence.",
            status: "TREATED",
          },
        ],
      },
      reviews: {
        create: [
          {
            type: "APPLICATION",
            outcome: "APPROVED",
            reviewerId: imran.id,
            comments: "Scope and effective employee figures verified against payroll summary.",
            completedAt: d("2026-03-10"),
          },
        ],
      },
      auditLogs: {
        create: [
          { bodyId, actorId: sara.id, action: "Lead created", toState: "LEAD", at: d("2026-02-20") },
          { bodyId, actorId: sara.id, action: "Converted to application", fromState: "LEAD", toState: "APPLICATION", at: d("2026-02-24") },
          { bodyId, actorId: imran.id, action: "Application accepted", fromState: "APPLICATION_REVIEW", toState: "APR", at: d("2026-03-10") },
          { bodyId, actorId: farhana.id, action: "APR v1 approved", at: d("2026-03-18") },
          { bodyId, actorId: sara.id, action: "Proposal issued", fromState: "APR", toState: "PROPOSAL", at: d("2026-03-20") },
          { bodyId, actorId: sara.id, action: "Contract signed", fromState: "PROPOSAL", toState: "CONTRACTED", at: d("2026-04-02") },
          { bodyId, actorId: kamal.id, action: "Stage 1 completed", fromState: "STAGE1", toState: "STAGE2", at: d("2026-06-12") },
        ],
      },
    },
    include: { aprs: true },
  });

  const bengalFees = computeFees(bengalDerivation, FEES);
  const bengalProposal = await prisma.proposal.create({
    data: {
      cycleId: bengalCycle.id,
      aprId: bengalCycle.aprs[0].id,
      version: 1,
      status: "ACCEPTED",
      currency: bengalFees.currency,
      total: bengalFees.total,
      validUntil: d("2026-05-20"),
      sentAt: d("2026-03-20"),
      decidedAt: d("2026-04-02"),
      notes: "Combined ISO 9001 / ISO 22000 programme, three-year cycle.",
    },
  });

  const bengalStage1 = await prisma.auditEvent.create({
    data: {
      cycleId: bengalCycle.id,
      type: "STAGE1",
      status: "COMPLETE",
      mandays: bengalDerivation.stages.STAGE1,
      plannedStart: d("2026-05-11"),
      plannedEnd: d("2026-05-12"),
      actualStart: d("2026-05-11"),
      actualEnd: d("2026-05-12"),
      conclusion: "System documented and internal audit cycle complete. Ready for Stage 2.",
      recommendation: "Proceed to Stage 2",
      team: { create: [{ userId: kamal.id, role: "TEAM_LEADER" }] },
      findings: {
        create: [
          {
            reference: "S1-01",
            clause: "ISO 22000 8.5.2",
            type: "MINOR",
            status: "CLOSED",
            description: "Hazard analysis did not cover the new pulse line.",
            correction: "Hazard analysis extended to cover the pulse line.",
            rootCause: "Change control did not trigger a HACCP review.",
            correctiveAction: "Change control procedure updated to require HACCP review.",
            dueDate: d("2026-06-10"),
            closedAt: d("2026-06-08"),
          },
        ],
      },
    },
  });

  await prisma.formRecord.create({
    data: {
      cycleId: bengalCycle.id,
      templateKey: "audit-report",
      scope: bengalStage1.id,
      templateVersion: AUDIT_REPORT_FORM.version,
      title: "Audit Report",
      submittedAt: d("2026-05-14"),
      submittedBy: "Kamal Uddin",
      schemaSnapshot: JSON.stringify(AUDIT_REPORT_FORM),
      data: JSON.stringify({
        auditType: "Stage 1",
        auditDates: "11–12 May 2026",
        standards: "ISO 9001:2015 and ISO 22000:2018 (combined)",
        sitesVisited: [{ site: "Bhaluka processing plant", date: "2026-05-11", employees: 210 }],
        team: [{ name: "Kamal Uddin", role: "Team leader", areas: "Documentation, internal audit, management review" }],
        executiveSummary:
          "The documented system covers the full scope. Internal audit and management review have each been through one complete cycle. **Ready for Stage 2**, subject to the hazard analysis being extended to the pulse line (S1-01).",
        effectiveness: "Not assessed at Stage 1; readiness only.",
        marksUsed: "No",
        recommendation: "Recommend certification once findings are closed",
        rationale: "One minor readiness gap raised; closure to be verified at Stage 2.",
        leadAuditor: "Kamal Uddin",
        reportDate: "2026-05-14",
      }),
    },
  });

  const bengalStage2 = await prisma.auditEvent.create({
    data: {
      cycleId: bengalCycle.id,
      type: "STAGE2",
      status: "COMPLETE",
      mandays: bengalDerivation.stages.STAGE2,
      plannedStart: d("2026-08-10"),
      plannedEnd: d("2026-08-13"),
      actualStart: d("2026-08-10"),
      actualEnd: d("2026-08-13"),
      sampledSiteIds: bengalSites.map((s) => s.id).join(","),
      planSentAt: d("2026-07-27"),
      planAgreedAt: d("2026-07-29"),
      planAgreedBy: "Shirin Akter",
      planAgreement: "Agreed in the client portal",
      conclusion:
        "System broadly effective. One major raised on monitoring records at the freezing CCP.",
      recommendation: "Certification recommended once the major is closed",
      team: {
        create: [
          { userId: kamal.id, role: "TEAM_LEADER" },
          { userId: nadia.id, role: "AUDITOR" },
        ],
      },
      findings: {
        create: [
          {
            reference: "S2-01",
            clause: "ISO 22000 8.5.4.3",
            type: "MAJOR",
            status: "RESPONDED",
            description:
              "Critical limit monitoring records for the blast freezer were missing for 9 of 30 sampled production days.",
            evidence: "CCP log book, June–July 2026; operator interview.",
            correction: "Missing days reviewed against product hold records; no product released.",
            rootCause: "Awaiting verification.",
            correctiveAction: "Daily CCP log countersigned by shift supervisor from 2026-08-20.",
            dueDate: d("2026-10-12"),
          },
          {
            reference: "S2-02",
            clause: "ISO 9001 7.1.5",
            type: "MINOR",
            status: "OPEN",
            description: "Two thermometers were outside their calibration due date.",
            dueDate: d("2026-11-13"),
          },
          {
            reference: "S2-03",
            clause: "ISO 9001 9.1.3",
            type: "OFI",
            status: "OPEN",
            description: "Trend analysis of customer complaints could be extended by product family.",
          },
        ],
      },
    },
  });

  // One report per visit: this one documents the Stage 2, and is submitted, so
  // the only thing between Bengal Agro and technical review is the open major.
  await prisma.formRecord.create({
    data: {
      cycleId: bengalCycle.id,
      templateKey: "audit-report",
      scope: bengalStage2.id,
      templateVersion: AUDIT_REPORT_FORM.version,
      title: "Audit Report",
      submittedAt: d("2026-08-17"),
      submittedBy: "Kamal Uddin",
      schemaSnapshot: JSON.stringify(AUDIT_REPORT_FORM),
      data: JSON.stringify({
        auditType: "Stage 2",
        auditDates: "10–13 August 2026",
        standards: "ISO 9001:2015 and ISO 22000:2018 (combined)",
        sitesVisited: [
          { site: "Bhaluka processing plant", date: "2026-08-10", employees: 210 },
          { site: "Cold store, Mymensingh", date: "2026-08-13", employees: 24 },
        ],
        team: [
          { name: "Kamal Uddin", role: "Team leader", areas: "HACCP, production, management system" },
          { name: "Nadia Islam", role: "Auditor", areas: "Purchasing, cold chain, despatch" },
        ],
        plan: [
          { time: "09:00", process: "Opening meeting", auditee: "Senior management", auditor: "KU" },
          { time: "09:30", process: "Intake and washing", auditee: "Production manager", auditor: "KU" },
          { time: "13:00", process: "Blast freezing CCP", auditee: "Shift supervisor", auditor: "KU" },
          { time: "15:00", process: "Cold chain and despatch", auditee: "Logistics lead", auditor: "NI" },
        ],
        executiveSummary:
          "The management system is **broadly effective** and the combined ISO 9001 / ISO 22000 scope was audited in full across both sites.\n\nThe organisation has clearly invested in the food safety team since Stage 1, and the hazard analysis extended to the pulse line has been implemented well. Traceability was demonstrated end to end during a mock recall completed in under two hours.\n\nOne area let the system down. Monitoring records at the blast-freezing CCP were incomplete for nine of the thirty production days sampled. No product was released against the missing records, so there is no evidence of a food safety failure, but the control itself was not demonstrably operating.",
        effectiveness:
          "The system meets the requirements of both standards with the exception noted.\n\n- Management review is genuine rather than a paper exercise; actions from the last review were traced to completion.\n- Internal audit covers the full scope but leans heavily on document review over process observation.\n- Competence records for the HACCP team are complete and current.",
        internalAudit:
          "A full internal audit cycle was completed in May 2026 by two trained auditors. Coverage was complete. *Recommendation:* increase the proportion of time spent observing operations at the CCPs.",
        changes:
          "A new pulse-based ready meal line was commissioned in March 2026. It is included in the scope and has been through hazard analysis.",
        marksUsed: "No",
        recommendation: "Recommend certification once findings are closed",
        rationale:
          "The major non-conformity at the freezing CCP must be closed with verified evidence before a certification decision can be taken. All other requirements are met.\n\nOnce the corrective action has been verified, the audit team recommends certification for the full combined scope.",
        nextAuditFocus:
          "1. Effectiveness of the CCP monitoring countersignature introduced in response to S2-01\n2. Calibration control across all monitoring equipment\n3. The new pulse line under normal production conditions",
        leadAuditor: "Kamal Uddin",
        reportDate: "2026-08-17",
      }),
    },
  });

  await prisma.document.createMany({
    data: [
      {
        cycleId: bengalCycle.id,
        type: "PROPOSAL",
        title: "Proposal GRS-2025-0114 v1",
        hash: "seed-proposal-1",
        snapshot: JSON.stringify({ total: bengalFees.total, currency: bengalFees.currency }),
        createdAt: d("2026-03-20"),
      },
      {
        cycleId: bengalCycle.id,
        type: "AUDIT_PLAN",
        title: "Stage 2 audit plan",
        hash: "seed-plan-1",
        snapshot: JSON.stringify({ auditEventId: bengalStage1.id }),
        createdAt: d("2026-07-28"),
      },
    ],
  });

  const delta = await prisma.organization.create({
    data: {
      name: "Delta Systems Ltd",
      country: "Bangladesh",
      address: "Level 8, Bashundhara Tower, Dhaka",
      sector: "Software and managed services",
      naceCode: "62.01",
      iafCodes: "33",
      contactName: "Rifat Zaman",
      contactEmail: "rifat@deltasystems.example",
      contactPhone: "+880 2 555 0202",
      sites: { create: [{ name: "Dhaka head office", employees: 145, isHeadOffice: true }] },
    },
  });
  const deltaSites = await prisma.site.findMany({ where: { organizationId: delta.id } });

  const deltaInput: AuditInput = {
    schemes: [{ scheme: "ISO27001" }],
    sites: deltaSites.map((s) => ({
      id: s.id,
      name: s.name,
      employees: s.employees,
      isHeadOffice: s.isHeadOffice,
    })),
    shifts: { count: 1, identical: true },
    adjustments: ["MATURE_SYSTEM", "REMOTE_ICT"],
    integrated: false,
  };
  const deltaDerivation = computeAudit(deltaInput);
  const deltaFees = computeFees(deltaDerivation, FEES);

  const deltaCycle = await prisma.certificationCycle.create({
    data: {
      reference: "GRS-2025-0042",
      organizationId: delta.id,
      state: "CERTIFIED",
      ownerId: sara.id,
      source: "Tender requirement",
      estimatedValue: 18500,
      schemes: JSON.stringify(deltaInput.schemes),
      scopeStatement:
        "Provision of custom software development and managed hosting services, in accordance with the Statement of Applicability v4.2 dated 2025-01-30.",
      decisionDate: d("2025-06-16"),
      expiryDate: d("2028-06-16"),
      aprs: {
        create: {
          version: 1,
          status: "APPROVED",
          input: JSON.stringify(deltaInput),
          derivation: JSON.stringify(deltaDerivation),
          feeInput: JSON.stringify(FEES),
          approvedById: farhana.id,
          approvedAt: d("2025-01-20"),
        },
      },
      risks: {
        create: {
          category: "IMPARTIALITY",
          description: "No prior relationship with GRS. No consultancy provided by GRS.",
          likelihood: 1,
          impact: 3,
          treatment: "Standard impartiality declaration signed by the audit team.",
          status: "TREATED",
        },
      },
      certificate: {
        create: {
          bodyId,
          number: "GRS/IS/2025/0042",
          schemes: "ISO27001",
          scope:
            "Provision of custom software development and managed hosting services, in accordance with the Statement of Applicability v4.2 dated 2025-01-30.",
          issueDate: d("2025-06-16"),
          expiryDate: d("2028-06-16"),
          status: "ACTIVE",
        },
      },
      auditLogs: {
        create: [
          { bodyId, actorId: tanvir.id, action: "Technical review approved", fromState: "TECHNICAL_REVIEW", toState: "DECISION", at: d("2025-06-10") },
          { bodyId, actorId: rashed.id, action: "Certification granted", fromState: "DECISION", toState: "CERTIFIED", at: d("2025-06-16") },
        ],
      },
    },
    include: { aprs: true },
  });

  const deltaProposal = await prisma.proposal.create({
    data: {
      cycleId: deltaCycle.id,
      aprId: deltaCycle.aprs[0].id,
      version: 1,
      status: "ACCEPTED",
      currency: deltaFees.currency,
      total: deltaFees.total,
      sentAt: d("2025-01-22"),
      decidedAt: d("2025-02-05"),
    },
  });

  const deltaStage2 = await prisma.auditEvent.create({
    data: {
      cycleId: deltaCycle.id,
      type: "STAGE2",
      status: "COMPLETE",
      mandays: deltaDerivation.stages.STAGE2,
      actualStart: d("2025-05-19"),
      actualEnd: d("2025-05-21"),
      planSentAt: d("2025-05-05"),
      planAgreedAt: d("2025-05-06"),
      planAgreedBy: "Rifat Zaman",
      planAgreement: "Agreed in the client portal",
      conclusion: "ISMS effective. All Annex A exclusions justified in the SoA.",
      recommendation: "Certification recommended",
      team: {
        create: [
          { userId: nadia.id, role: "TEAM_LEADER" },
          { userId: kamal.id, role: "AUDITOR" },
        ],
      },
      findings: {
        create: {
          reference: "S2-01",
          clause: "ISO 27001 A.8.16",
          type: "MINOR",
          status: "CLOSED",
          description: "Monitoring alerts were not reviewed within the documented 24-hour target.",
          correctiveAction: "Alert triage rota introduced; SLA dashboard added.",
          closedAt: d("2025-06-05"),
        },
      },
    },
  });

  await prisma.review.createMany({
    data: [
      {
        cycleId: deltaCycle.id,
        auditEventId: deltaStage2.id,
        type: "TECHNICAL",
        outcome: "APPROVED",
        reviewerId: tanvir.id,
        comments:
          "Audit trail complete, competence of the team verified, scope wording consistent with the SoA.",
        completedAt: d("2025-06-10"),
      },
      {
        cycleId: deltaCycle.id,
        auditEventId: deltaStage2.id,
        type: "DECISION",
        outcome: "APPROVED",
        reviewerId: rashed.id,
        comments: "Certification granted for a three-year cycle.",
        completedAt: d("2025-06-16"),
      },
    ],
  });

  // Portal clients. Each is scoped to one organisation and sees nothing else.
  // Meghna is still a lead, Bengal Agro is mid-cycle with open findings to
  // answer, and Delta is certified. Between them the portal can be seen at
  // every stage that asks something of a client.
  const clients = await Promise.all(
    [
      { name: "Anwar Kabir", email: "anwar@meghnatex.example", roles: "CLIENT", organizationId: meghna.id },
      { name: "Rifat Zaman", email: "rifat@deltasystems.example", roles: "CLIENT", organizationId: delta.id },
      { name: "Shirin Akter", email: "shirin@bengalagro.example", roles: "CLIENT", organizationId: bengal.id },
    ].map((data) => prisma.user.create({ data: { ...data, passwordHash: PW } })),
  );

  // Bengal: year 1 settled, year 2 part paid, year 3 badly overdue with a
  // credit note against it. Delta, certified longer, has a clean first year and
  // one invoice that has just tipped past due.
  await seedInvoices(bengalCycle.id, bengalProposal.id, bengalFees, [
    { issuedDaysAgo: 400, paidFraction: 1 },
    { issuedDaysAgo: 120, paidFraction: 0.45 },
    { issuedDaysAgo: 77, paidFraction: 0, credit: true },
  ]);

  await seedInvoices(deltaCycle.id, deltaProposal.id, deltaFees, [
    { issuedDaysAgo: 300, paidFraction: 1 },
    { issuedDaysAgo: 38, paidFraction: 0 },
  ]);

  // Two links: one public, which opens a lead for a stranger, and one only ever
  // sent to existing clients. The diary underneath holds one of each state a
  // registrar has to be able to act on.
  const discovery = await prisma.bookingLink.create({
    data: {
      slug: "discovery-call",
      name: "Book a discovery call",
      purpose:
        "Thirty minutes to talk through which standard fits, what an audit involves and roughly what it costs. No obligation, and no sales script.",
      kind: "CALL",
      durationMins: 30,
      ownerId: sara.id,
      availability: JSON.stringify(DEFAULT_WINDOWS),
      noticeHours: 24,
      horizonDays: 21,
      location: "Video call — we send the joining link",
      createsLead: true,
    },
  });

  const clientReview = await prisma.bookingLink.create({
    data: {
      slug: "certification-review",
      name: "Certification review meeting",
      purpose:
        "For clients already on our books: scope changes, findings, or planning the next audit window.",
      kind: "REVIEW",
      durationMins: 45,
      availability: JSON.stringify([
        { day: 3, from: "09:00", to: "12:00" },
        { day: 5, from: "13:00", to: "16:30" },
      ]),
      noticeHours: 48,
      horizonDays: 30,
      location: "Video call",
      createsLead: false,
    },
  });

  /*
    A wall-clock hour in the body's own zone, not the seeding machine's — the
    same seed has to produce the same working day whether it is run in Dhaka or
    on a build box in UTC.
  */
  const at = (days: number, hour: number) => {
    const c = civilIn(BODY_ZONE, new Date(Date.now() + days * 86_400_000));
    return instantOf(BODY_ZONE, c.year, c.month, c.day, hour * 60);
  };

  await Promise.all(
    [
      {
        organizationId: meghna.id,
        bookingLinkId: discovery.id,
        ownerId: sara.id,
        kind: "CALL",
        title: "Book a discovery call",
        start: at(2, 10),
        durationMins: 30,
        status: "CONFIRMED",
        location: "Video call — we send the joining link",
        contactName: "Anwar Kabir",
        contactEmail: "anwar@meghnatex.example",
        contactPhone: "+880 2 555 0140",
        timeZone: BODY_ZONE,
        notes: "Wants ISO 9001 and 14001 together; three sites, one of them dyeing.",
      },
      {
        organizationId: bengal.id,
        cycleId: bengalCycle.id,
        bookingLinkId: clientReview.id,
        ownerId: kamal.id,
        kind: "CLOSING",
        title: "Stage 2 closing meeting",
        start: at(4, 15),
        durationMins: 60,
        status: "CONFIRMED",
        location: "Bhaluka processing plant",
        contactName: "Shirin Akter",
        contactEmail: "shirin@bengalagro.example",
      },
      {
        organizationId: delta.id,
        cycleId: deltaCycle.id,
        ownerId: farhana.id,
        kind: "REVIEW",
        title: "Surveillance planning",
        start: at(9, 11),
        durationMins: 45,
        status: "REQUESTED",
        location: "Video call",
        contactName: "Rifat Zaman",
        contactEmail: "rifat@deltasystems.example",
        // Booked from their Singapore office — their confirmation reads SGT.
        timeZone: "Asia/Singapore",
        notes: "Asked whether the new Chattogram office needs to be in the sample.",
      },
      {
        organizationId: bengal.id,
        cycleId: bengalCycle.id,
        ownerId: sara.id,
        kind: "MEETING",
        title: "Contract signature",
        start: at(-21, 14),
        durationMins: 30,
        status: "COMPLETED",
        location: "Client office",
        contactName: "Shirin Akter",
        contactEmail: "shirin@bengalagro.example",
      },
      {
        organizationId: meghna.id,
        bookingLinkId: discovery.id,
        ownerId: sara.id,
        kind: "CALL",
        title: "Book a discovery call",
        start: at(-6, 10),
        durationMins: 30,
        status: "CANCELLED",
        cancelledAt: at(-8, 9),
        cancelReason: "Client asked to move it until the Gazipur headcount is confirmed",
        contactName: "Anwar Kabir",
        contactEmail: "anwar@meghnatex.example",
      },
    ].map((data, i) =>
      // The token is the booker's own link to the meeting. Predictable here
      // because a seed is a demo; minted from crypto.randomBytes in the app.
      prisma.appointment.create({ data: { ...data, token: `seed-appointment-${i + 1}` } }),
    ),
  );

  // One complaint about a certified client, taken through the whole §9.8
  // process, so the register is not empty in the demo.
  const complaint = await prisma.case.create({
    data: {
      reference: "CMP-2026-001",
      kind: "COMPLAINT",
      status: "CLOSED",
      channel: "PUBLIC",
      organizationId: delta.id,
      cycleId: deltaCycle.id,
      subject: "Certificate shown for a site outside scope",
      description:
        "Delta Systems' website shows the ISO/IEC 27001 mark on the page for its Chattogram data centre, which I understand is not certified.",
      raisedByName: "Tahmid Rahman",
      raisedByEmail: "tahmid@example.com",
      aboutClient: true,
      handlerId: farhana.id,
      investigation: "Website checked 12 Sep: mark shown on the Chattogram page. The certificate scope covers Dhaka only.",
      outcome: "UPHELD",
      decision: "The mark was used on a page for a site outside the certified scope, contrary to the certification agreement.",
      correctiveAction: "Client removed the mark from the page on 18 Sep. Use of marks to be checked at the next surveillance.",
      decidedById: rashed.id,
      decidedAt: d("2026-09-16"),
      referredToClientAt: d("2026-09-13"),
      publicDisclosure: "NOT_AGREED",
      receivedAt: d("2026-09-10"),
      acknowledgedAt: d("2026-09-10"),
      closedAt: d("2026-09-20"),
    },
  });
  await prisma.auditLog.createMany({
    data: [
      { at: d("2026-09-10"), action: "Complaint CMP-2026-001 received", detail: complaint.subject },
      { at: d("2026-09-11"), actorId: farhana.id, action: "Validated; assigned to Farhana Rahman" },
      { at: d("2026-09-13"), actorId: farhana.id, action: "Referred to Delta Systems Ltd" },
      { at: d("2026-09-16"), actorId: rashed.id, action: "Decided: Upheld", detail: complaint.decision },
      { at: d("2026-09-20"), actorId: farhana.id, action: "Closed; formal notice sent" },
    ].map((l) => ({ ...l, caseId: complaint.id, cycleId: deltaCycle.id, organizationId: delta.id })),
  });

  const counts = {
    users: users.length + clients.length,
    organizations: await prisma.organization.count(),
    cycles: await prisma.certificationCycle.count(),
    findings: await prisma.finding.count(),
    invoices: await prisma.invoice.count(),
    payments: await prisma.payment.count(),
    bookingLinks: await prisma.bookingLink.count(),
    appointments: await prisma.appointment.count(),
  };
  console.log("Seeded", counts);
  console.log(
    `Bengal Agro combined programme: ${bengalDerivation.initial} mandays, ${bengalFees.currency} ${bengalFees.total}`,
  );
  console.log(
    `Delta Systems programme: ${deltaDerivation.initial} mandays, ${deltaFees.currency} ${deltaFees.total}`,
  );
}

/**
 * Competence files that are worth opening: Kamal's is in order, Nadia's
 * witness is overdue and a course has lapsed, Tanvir reviews but has never
 * been evaluated, Rashed has not been inducted.
 */
async function seedCompetence(p: Record<"farhana" | "kamal" | "nadia" | "tanvir" | "rashed", { id: string }>) {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const allocate = (userId: string, scheme: string, codes: number[], fn: string, basis: string) =>
    prisma.iafAllocation.createMany({ data: codes.map((iafCode) => ({ userId, scheme, iafCode, function: fn, basis, grantedById: p.farhana.id, grantedAt: d("2025-02-01") })) });
  await allocate(p.kamal.id, "ISO9001", [3, 4, 17, 33], "AUDIT", "Lead auditor since 2016; 40+ audits in textiles and food; sector work history reviewed by panel.");
  await allocate(p.kamal.id, "ISO14001", [4, 12], "AUDIT", "EMS lead auditor course 2019; 12 witnessed audits in textile dyeing.");
  await allocate(p.kamal.id, "ISO22000", [3], "AUDIT", "Food safety lead auditor; 6 years QA in food processing.");
  await allocate(p.kamal.id, "ISO27001", [33], "AUDIT", "ISMS lead auditor 2021; IT background.");
  await allocate(p.nadia.id, "ISO9001", [3, 33, 35], "AUDIT", "QMS lead auditor; consultancy background in services.");
  await allocate(p.nadia.id, "ISO27001", [33], "AUDIT", "ISMS lead auditor 2022.");
  await allocate(p.nadia.id, "ISO22000", [3], "AUDIT", "FSMS lead auditor; HACCP practitioner.");
  await allocate(p.tanvir.id, "ISO9001", [3, 4, 33], "REVIEW", "15 years auditing; former scheme lead for QMS.");
  await allocate(p.tanvir.id, "ISO22000", [3], "REVIEW", "Food technologist; FSMS lead auditor.");
  await allocate(p.tanvir.id, "ISO27001", [33], "REVIEW", "ISMS lead auditor; reviewed 30+ ISMS reports.");
  await allocate(p.rashed.id, "ISO9001", [3, 4, 33], "REVIEW", "Certification committee member since 2018.");
  await allocate(p.rashed.id, "ISO22000", [3], "REVIEW", "Certification committee; food sector.");
  await allocate(p.rashed.id, "ISO27001", [33], "REVIEW", "Certification committee; ISMS.");

  await prisma.competenceRecord.createMany({
    data: [
      { userId: p.kamal.id, kind: "INDUCTION", title: "GRS induction: procedures, impartiality, confidentiality", date: d("2016-03-01"), hours: 16 },
      { userId: p.kamal.id, kind: "TRAINING", title: "ISO 9001:2015 lead auditor (CQI/IRCA)", date: d("2016-05-20"), provider: "Bureau Training BD", hours: 40, scheme: "ISO9001" },
      { userId: p.kamal.id, kind: "TRAINING", title: "Annual auditor calibration", date: d("2026-02-10"), hours: 6, expiresAt: d("2027-02-10") },
      { userId: p.kamal.id, kind: "WITNESS", title: "Stage 2 witness, ISO 9001", date: d("2025-04-14"), outcome: "SATISFACTORY", assessorId: p.farhana.id, scheme: "ISO9001", iafCode: 4, notes: "Sound sampling, clear NC wording." },
      { userId: p.kamal.id, kind: "EVALUATION", title: "Annual review 2026", date: d("2026-05-30"), rating: 4, assessorId: p.farhana.id, notes: "6 audits, two TR comments, no complaints." },
      { userId: p.nadia.id, kind: "INDUCTION", title: "GRS induction: procedures, impartiality, confidentiality", date: d("2021-09-01"), hours: 16 },
      { userId: p.nadia.id, kind: "TRAINING", title: "Annual auditor calibration", date: d("2024-11-01"), hours: 6, expiresAt: d("2025-11-01") },
      { userId: p.nadia.id, kind: "WITNESS", title: "Surveillance witness, ISO 27001", date: d("2022-06-08"), outcome: "IMPROVE", assessorId: p.farhana.id, scheme: "ISO27001", iafCode: 33, notes: "Strengthen Annex A sampling." },
      { userId: p.nadia.id, kind: "EVALUATION", title: "Annual review 2026", date: d("2026-01-15"), rating: 3, assessorId: p.farhana.id },
      { userId: p.tanvir.id, kind: "INDUCTION", title: "GRS induction: procedures, impartiality, confidentiality", date: d("2019-01-07"), hours: 16 },
    ],
  });
}

/** Wipes every body and loads the demo. Used by `pnpm seed` and the dev-only reset endpoint. */
export const runSeed = main;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => rawPrisma.$disconnect());
}
