"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { send } from "@/lib/api";
import { STEPS } from "@iinone/core/dunning";

/**
 * Configuration forms, posting to /api/settings. These forms have never shown
 * a message: a refusal is an error page, so a failed write cannot pass for a
 * saved one.
 */

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string, fallback = 0) => {
  const n = Number(f.get(k));
  return Number.isFinite(n) ? n : fallback;
};

const must = <T>(r: { data: T } | { error: string }): T => {
  if ("error" in r) throw new Error(r.error);
  return r.data;
};

/** Settings reach almost every screen, so a change invalidates the whole tree. */
const refresh = () => revalidatePath("/", "layout");

export async function saveIdentity(formData: FormData) {
  const keys = ["legalName", "tradingName", "address", "country", "website", "email", "phone", "taxRegNo", "companyRegNo", "accreditationBody", "accreditationNo", "timeZone"];
  must(await send("PUT", "/settings/identity", Object.fromEntries(keys.map((k) => [k, str(formData, k)]))));
  refresh();
}

export async function saveBilling(formData: FormData) {
  must(
    await send("PUT", "/settings/billing", {
      baseCurrency: str(formData, "baseCurrency"),
      invoicePrefix: str(formData, "invoicePrefix"),
      paymentTermsDays: num(formData, "paymentTermsDays", 30),
      remitTo: str(formData, "remitTo"),
      offsets: STEPS.map((s, i) => num(formData, `offset_${i}`, s.offsetDays)),
    }),
  );
  refresh();
}

export async function saveFees(formData: FormData) {
  const keys = ["dayRate", "travelDayRate", "travelDaysPerVisit", "expensesPerVisit", "annualFee", "applicationFee", "certificateFee", "annualIncreasePercent"];
  must(await send("PUT", "/settings/fees", Object.fromEntries(keys.map((k) => [k, num(formData, k)]))));
  refresh();
}

export async function saveSchemeBands(formData: FormData) {
  must(
    await send("PUT", `/settings/schemes/${str(formData, "scheme")}`, {
      bandOverrides: str(formData, "bandOverrides"),
      notes: str(formData, "notes"),
    }),
  );
  refresh();
  redirect("/settings/schemes");
}

export async function signOffTable(formData: FormData) {
  must(await send("POST", `/settings/schemes/${str(formData, "scheme")}/sign-off`, { controlledCopy: str(formData, "controlledCopy") }));
  refresh();
}

export async function revokeSignOff(formData: FormData) {
  must(await send("DELETE", `/settings/schemes/${str(formData, "scheme")}/sign-off`));
  refresh();
}

const person = (formData: FormData) => ({
  name: str(formData, "name"),
  email: str(formData, "email"),
  roles: formData.getAll("roles").map(String),
  organizationId: str(formData, "organizationId"),
  timeZone: str(formData, "timeZone"),
  competences: formData.getAll("competences").map(String),
});

export async function createUser(formData: FormData) {
  const { id } = must(await send<{ id: string }>("POST", "/settings/people", person(formData)));
  refresh();
  redirect(`/settings/people/${id}`);
}

export async function resendInvite(formData: FormData) {
  must(await send("POST", `/settings/people/${str(formData, "id")}/invite`));
  refresh();
}

export async function updateUser(formData: FormData) {
  must(await send("PUT", `/settings/people/${str(formData, "id")}`, person(formData)));
  refresh();
}

export async function deleteUser(formData: FormData) {
  must(await send("DELETE", `/settings/people/${str(formData, "id")}`));
  refresh();
  redirect("/settings/people");
}

export async function addDeclaration(formData: FormData) {
  must(
    await send("POST", `/settings/people/${str(formData, "userId")}/declarations`, {
      organizationId: str(formData, "organizationId"),
      reason: str(formData, "reason"),
      detail: str(formData, "detail"),
      expiresAt: str(formData, "expiresAt"),
    }),
  );
  refresh();
}

export async function removeDeclaration(formData: FormData) {
  must(await send("DELETE", `/settings/declarations/${str(formData, "id")}`));
  refresh();
}
