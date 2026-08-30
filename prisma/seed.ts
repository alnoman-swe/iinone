import { prisma } from "../src/lib/db.ts";
import { computeAudit } from "../src/lib/manday/index.ts";
import { computeFees, type FeeInput } from "../src/lib/manday/fees.ts";
import type { AuditInput } from "../src/lib/manday/types.ts";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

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

async function seedTemplates() {
  const templates = [
    {
      key: "application",
      name: "Application for Certification",
      category: "SALES",
      intro:
        "Completed by the client. Drives the audit duration calculation, so the size figures are verified at review.",
      schema: APPLICATION_FORM,
    },
    {
      key: "audit-report",
      name: "Audit Report",
      category: "AUDIT",
      intro:
        "Written by the team leader after each audit and read by the certification decision maker.",
      schema: AUDIT_REPORT_FORM,
    },
  ];

  for (const t of templates) {
    await prisma.formTemplate.create({
      data: { ...t, version: t.schema.version, schema: JSON.stringify(t.schema) },
    });
  }
}

async function reset() {
  // Order matters: children first.
  await prisma.auditLog.deleteMany();
  await prisma.document.deleteMany();
  await prisma.risk.deleteMany();
  await prisma.certificate.deleteMany();
  await prisma.review.deleteMany();
  await prisma.finding.deleteMany();
  await prisma.auditTeamMember.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.proposal.deleteMany();
  await prisma.apr.deleteMany();
  await prisma.application.deleteMany();
  await prisma.formRecord.deleteMany();
  await prisma.certificationCycle.deleteMany();
  await prisma.formTemplate.deleteMany();
  await prisma.site.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.user.deleteMany();
}

async function main() {
  await reset();
  await seedTemplates();

  const users = await Promise.all(
    [
      { name: "Sara Ahmed", email: "sara@grs.example", roles: "SALES" },
      { name: "Imran Hossain", email: "imran@grs.example", roles: "APP_REVIEWER,ADMIN" },
      { name: "Farhana Rahman", email: "farhana@grs.example", roles: "SCHEME_MANAGER,APP_REVIEWER" },
      { name: "Kamal Uddin", email: "kamal@grs.example", roles: "AUDITOR" },
      { name: "Nadia Islam", email: "nadia@grs.example", roles: "AUDITOR" },
      { name: "Tanvir Chowdhury", email: "tanvir@grs.example", roles: "TECHNICAL_REVIEWER" },
      { name: "Rashed Karim", email: "rashed@grs.example", roles: "DECISION_MAKER" },
    ].map((data) => prisma.user.create({ data })),
  );
  const [sara, imran, farhana, kamal, nadia, tanvir, rashed] = users;

  // ---------------------------------------------------------------- Lead only
  const meghna = await prisma.organization.create({
    data: {
      name: "Meghna Textiles Ltd",
      country: "Bangladesh",
      address: "Plot 42, Savar EPZ, Dhaka",
      sector: "Textile manufacturing",
      naceCode: "13.20",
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
      schemes: JSON.stringify([{ scheme: "ISO9001" }, { scheme: "ISO14001" }]),
      scopeStatement: "Manufacture of knitted fabric and garments.",
      auditLogs: {
        create: { actorId: sara.id, action: "Lead created", toState: "LEAD" },
      },
    },
  });

  // -------------------------------------------- Mid Stage 2 with an open major
  const bengal = await prisma.organization.create({
    data: {
      name: "Bengal Agro Foods Ltd",
      country: "Bangladesh",
      address: "Bhaluka Industrial Area, Mymensingh",
      sector: "Food processing",
      naceCode: "10.39",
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
      schemes: JSON.stringify(bengalInput.schemes),
      scopeStatement:
        "Processing and packing of ready-to-eat frozen vegetable and pulse products.",
      forms: {
        create: {
          templateKey: "application",
          templateVersion: APPLICATION_FORM.version,
          title: "Application for Certification",
          submittedAt: d("2026-03-02"),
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
          { actorId: sara.id, action: "Lead created", toState: "LEAD", at: d("2026-02-20") },
          { actorId: sara.id, action: "Converted to application", fromState: "LEAD", toState: "APPLICATION", at: d("2026-02-24") },
          { actorId: imran.id, action: "Application accepted", fromState: "APPLICATION_REVIEW", toState: "APR", at: d("2026-03-10") },
          { actorId: farhana.id, action: "APR v1 approved", at: d("2026-03-18") },
          { actorId: sara.id, action: "Proposal issued", fromState: "APR", toState: "PROPOSAL", at: d("2026-03-20") },
          { actorId: sara.id, action: "Contract signed", fromState: "PROPOSAL", toState: "CONTRACTED", at: d("2026-04-02") },
          { actorId: kamal.id, action: "Stage 1 completed", fromState: "STAGE1", toState: "STAGE2", at: d("2026-06-12") },
        ],
      },
    },
    include: { aprs: true },
  });

  const bengalFees = computeFees(bengalDerivation, FEES);
  await prisma.proposal.create({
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

  await prisma.auditEvent.create({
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

  // ------------------------------------------ Certified, surveillance overdue
  const delta = await prisma.organization.create({
    data: {
      name: "Delta Systems Ltd",
      country: "Bangladesh",
      address: "Level 8, Bashundhara Tower, Dhaka",
      sector: "Software and managed services",
      naceCode: "62.01",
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
          description: "No prior GRS relationship. No consultancy provided by GRS.",
          likelihood: 1,
          impact: 3,
          treatment: "Standard impartiality declaration signed by the audit team.",
          status: "TREATED",
        },
      },
      certificate: {
        create: {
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
          { actorId: tanvir.id, action: "Technical review approved", fromState: "TECHNICAL_REVIEW", toState: "DECISION", at: d("2025-06-10") },
          { actorId: rashed.id, action: "Certification granted", fromState: "DECISION", toState: "CERTIFIED", at: d("2025-06-16") },
        ],
      },
    },
    include: { aprs: true },
  });

  await prisma.proposal.create({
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

  const counts = {
    users: users.length,
    organizations: await prisma.organization.count(),
    cycles: await prisma.certificationCycle.count(),
    findings: await prisma.finding.count(),
  };
  console.log("Seeded", counts);
  console.log(
    `Bengal Agro combined programme: ${bengalDerivation.initial} mandays, ${bengalFees.currency} ${bengalFees.total}`,
  );
  console.log(
    `Delta Systems programme: ${deltaDerivation.initial} mandays, ${deltaFees.currency} ${deltaFees.total}`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
