"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { send } from "@/lib/api";
import type { ActionResult } from "@/lib/action-result";

/**
 * The client record's forms, posting to /api/clients. The rules live in the
 * API's ClientsService; these only translate FormData and refresh the screens.
 */

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

const orgFields = (fd: FormData) => ({
  name: str(fd, "name").trim(),
  country: str(fd, "country"),
  address: str(fd, "address"),
  website: str(fd, "website"),
  sector: str(fd, "sector"),
  naceCode: str(fd, "naceCode"),
  iafCodes: fd.getAll("iafCodes").map(String).join(","),
  contactName: str(fd, "contactName"),
  contactEmail: str(fd, "contactEmail"),
  contactPhone: str(fd, "contactPhone"),
  billingEmail: str(fd, "billingEmail"),
  baseCurrency: str(fd, "baseCurrency") || undefined,
});

// ponytail: a client's details and sites feed every cycle it holds, its portal
// and the register, so every screen is refreshed rather than tracking which.
// Every page reads cookies and renders per request, so this only clears the
// router cache.
const refresh = () => revalidatePath("/", "layout");

export async function createClient(_prev: unknown, fd: FormData): Promise<ActionResult> {
  const res = await send<{ id: string }>("POST", "/clients", {
    ...orgFields(fd),
    employees: Number(fd.get("employees") ?? 1),
    openLead: fd.get("openLead") === "on",
    standards: fd.getAll("standards").map(String),
    source: str(fd, "source"),
  });
  if ("error" in res) return res;
  refresh();
  redirect(`/clients/${res.data.id}`);
}

export async function updateClient(id: string, _prev: unknown, fd: FormData): Promise<ActionResult> {
  const res = await send("PATCH", `/clients/${id}`, orgFields(fd));
  if ("error" in res) return res;
  refresh();
  return { saved: new Date().toISOString() };
}

/** A second scheme, or the next three-year cycle, for a client already on file. */
export async function openCycleForClient(organizationId: string, _prev: unknown, fd: FormData): Promise<ActionResult> {
  const res = await send<{ id: string }>("POST", `/clients/${organizationId}/cycles`, {
    source: str(fd, "source"),
    estimatedValue: Number(fd.get("estimatedValue") ?? 0),
    standards: fd.getAll("standards").map(String),
    scopeStatement: str(fd, "scopeStatement"),
  });
  if ("error" in res) return res;
  refresh();
  redirect(`/cycles/${res.data.id}`);
}

export async function addClientSite(organizationId: string, _prev: unknown, fd: FormData): Promise<ActionResult> {
  const res = await send<{ id: string }>("POST", `/clients/${organizationId}/sites`, {
    name: str(fd, "name"),
    address: str(fd, "address"),
    employees: Number(fd.get("employees") ?? 0),
    kind: str(fd, "kind") || "SATELLITE",
    processes: str(fd, "processes"),
  });
  if ("error" in res) return res;
  refresh();
  return { created: res.data.id };
}

export async function removeClientSite(organizationId: string, siteId: string): Promise<ActionResult> {
  const res = await send("DELETE", `/clients/${organizationId}/sites/${siteId}`);
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

/** Opens the portal to the organisation's named contact. */
export async function inviteClientUser(organizationId: string): Promise<ActionResult> {
  const res = await send<{ userId: string }>("POST", `/clients/${organizationId}/invite`);
  if ("error" in res) return res;
  refresh();
  redirect(`/settings/people/${res.data.userId}`);
}
