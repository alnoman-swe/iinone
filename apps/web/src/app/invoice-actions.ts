"use server";

import { revalidatePath } from "next/cache";

import { send } from "@/lib/api";
import { refreshCycle } from "@/lib/refresh";

/**
 * Invoicing's forms, posting to the API's InvoicesService. Same contract as
 * always: `{ ok }` or `{ error }`, and the screens that show money refreshed.
 */

function refresh(cycleId?: string) {
  revalidatePath("/invoices");
  revalidatePath("/invoices/outbox");
  // The client reads these same invoices in the portal, so both surfaces go.
  if (cycleId) refreshCycle(cycleId);
}

type Res<T> = { data: T } | { error: string };

/** What every invoicing control reads back. */
type Done = { ok?: boolean; error?: string; id?: string; url?: string; status?: string; sent?: number };

/** Refreshes the cycle the API names, and hands back `{ ok, ...rest }` or the refusal. */
function done(res: Res<{ cycleId?: string; [k: string]: unknown }>): Done {
  if ("error" in res) return { error: res.error };
  const { cycleId, ...rest } = res.data;
  refresh(cycleId);
  return { ok: true, ...(rest as Done) };
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

export async function generateInvoices(cycleId: string) {
  const res = await send<{ created: number }>("POST", `/cycles/${cycleId}/invoices/generate`);
  if ("error" in res) return res;
  refresh(cycleId);
  return { ok: true, created: res.data.created };
}

export async function createInvoice(cycleId: string) {
  return done(await send<{ id: string; cycleId: string }>("POST", `/cycles/${cycleId}/invoices`));
}

/** The invoice mirrored and negated, as its own numbered document. */
export async function createCreditNote(invoiceId: string) {
  return done(await send<{ id: string; cycleId: string }>("POST", `/invoices/${invoiceId}/credit-note`));
}

/** Lines are replaced wholesale, and only ever on a draft. */
export async function saveInvoice(invoiceId: string, formData: FormData) {
  const qtys = formData.getAll("qty").map(Number);
  const units = formData.getAll("unit").map(Number);
  const rates = formData.getAll("taxRate").map(Number);
  const num = (n: number) => (Number.isFinite(n) ? n : 0);
  const res = await send<{ cycleId: string }>("PUT", `/invoices/${invoiceId}`, {
    title: str(formData, "title"),
    notes: str(formData, "notes"),
    currency: formData.get("currency") === null ? undefined : str(formData, "currency"),
    fxRate: num(Number(formData.get("fxRate") ?? 1)),
    defaultTaxRate: num(Number(formData.get("defaultTaxRate") ?? 0)),
    defaultTaxLabel: formData.get("defaultTaxLabel") === null ? undefined : str(formData, "defaultTaxLabel"),
    lines: formData
      .getAll("label")
      .map(String)
      .map((label, i) => ({ label, qty: num(qtys[i]), unit: num(units[i]), taxRate: num(rates[i]) })),
  });
  if ("error" in res) return res;
  refresh(res.data.cycleId);
  return { saved: new Date().toISOString() };
}

/** Issuing assigns the number, starts the payment clock and freezes the rate. */
export async function issueInvoice(invoiceId: string) {
  return done(await send<{ cycleId: string }>("POST", `/invoices/${invoiceId}/issue`));
}

export async function voidInvoice(invoiceId: string, reason: string) {
  return done(await send<{ cycleId: string }>("POST", `/invoices/${invoiceId}/void`, { reason }));
}

export async function recordPayment(invoiceId: string, formData: FormData) {
  return done(
    await send<{ cycleId: string }>("POST", `/invoices/${invoiceId}/payments`, {
      amount: Number(formData.get("amount") ?? 0),
      method: str(formData, "method") || "BANK_TRANSFER",
      reference: str(formData, "reference"),
      receivedAt: str(formData, "receivedAt"),
    }),
  );
}

export async function deletePayment(paymentId: string) {
  return done(await send<{ cycleId: string }>("DELETE", `/payments/${paymentId}`));
}

export async function emailInvoice(invoiceId: string) {
  return done(await send<{ cycleId: string; status: string }>("POST", `/invoices/${invoiceId}/email`));
}

export async function resendEmail(emailId: string) {
  return done(await send<{ status: string }>("POST", `/emails/${emailId}/resend`));
}

/** Sweeps every open invoice and sends at most one chase each. */
export async function runDunning() {
  return done(await send<{ sent: number }>("POST", "/invoices/dunning"));
}

export async function createPaymentIntent(invoiceId: string) {
  return done(await send<{ url: string; cycleId: string }>("POST", `/invoices/${invoiceId}/intent`));
}

/**
 * The public pay page's own action. No session: the token is the
 * authorisation, and the API checks it.
 */
export async function settleByToken(slug: string, token: string) {
  const res = await send<{ cycleId: string; already: boolean }>("POST", `/pay/${slug}/${token}/settle`);
  if ("error" in res) return res;
  revalidatePath(`/${slug}/pay/${token}`);
  refresh(res.data.cycleId);
  return { ok: true, already: res.data.already };
}
