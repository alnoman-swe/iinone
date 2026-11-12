import type { FeeInput } from "./manday/fees.ts";

/** The certification body row, as far as the issuer block and fee book read it. */
export type BodyLike = {
  tradingName: string;
  legalName: string;
  accreditationBody: string;
  accreditationNo: string;
  address: string;
  country: string;
  email: string;
  phone: string;
  website: string;
  companyRegNo: string;
  taxRegNo: string;
  remitTo: string;
  baseCurrency: string;
  dayRate: number;
  travelDaysPerVisit: number;
  travelDayRate: number;
  expensesPerVisit: number;
  annualFee: number;
  applicationFee: number;
  certificateFee: number;
  annualIncreasePercent: number;
};

/**
 * The issuer block. Every outward document — proposal, invoice, certificate,
 * payment page, email — prints this rather than a hardcoded name, which is the
 * whole point of the identity screen and, for the accreditation line, ISO
 * 17021-1 §8.3.
 */
export const issuerOf = (b: BodyLike) => {
  const name = b.tradingName || b.legalName || "Certification body";
  const legalName = b.legalName && b.legalName !== name ? b.legalName : "";
  const accreditation = b.accreditationBody
    ? `Accredited by ${b.accreditationBody}${b.accreditationNo ? ` · ${b.accreditationNo}` : ""} to ISO/IEC 17021-1`
    : "Certification body · ISO/IEC 17021-1";

  return {
    name,
    /** Only when it differs from the trading name, so nothing is printed twice. */
    legalName,
    accreditation,
    address: [b.address, b.country].filter(Boolean).join("\n"),
    contact: [b.email, b.phone, b.website].filter(Boolean).join(" · "),
    registrations: [
      b.companyRegNo && `Reg. ${b.companyRegNo}`,
      b.taxRegNo && `Tax ${b.taxRegNo}`,
    ]
      .filter(Boolean)
      .join(" · "),
    remitTo: b.remitTo,
    /** One line for the foot of an email. */
    footer: [legalName || name, accreditation, b.email, b.phone, b.website].filter(Boolean).join(" · "),
  };
};

export type Issuer = ReturnType<typeof issuerOf>;

/** The fee book, in the shape `computeFees` already takes. */
export const feeBookOf = (b: BodyLike): FeeInput => ({
  currency: b.baseCurrency,
  dayRate: b.dayRate,
  travelDaysPerVisit: b.travelDaysPerVisit,
  travelDayRate: b.travelDayRate,
  expensesPerVisit: b.expensesPerVisit,
  annualFee: b.annualFee,
  applicationFee: b.applicationFee,
  certificateFee: b.certificateFee,
  annualIncreasePercent: b.annualIncreasePercent,
});
