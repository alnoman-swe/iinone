"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { send } from "@/lib/api";
import { refreshCycle } from "@/lib/refresh";
import type { ActionResult } from "@/lib/action-result";

/**
 * Appointments, booking links, and the two public doors: /book/[slug] and
 * /enquire. The rules — offered-slot checks, the spam trap's consequences,
 * who may attach a booking to which cycle — live in the API's
 * AppointmentsService; these translate the forms.
 */

const refreshAppointments = (cycleId?: string | null) => {
  revalidatePath("/appointments");
  revalidatePath("/clients", "layout");
  if (cycleId) refreshCycle(cycleId);
};

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

/** A hidden `nickname` field: a person never sees it, a bot fills every field it finds. */
const trapped = (fd: FormData) => str(fd, "nickname").length > 0;

// ============================================================ staff: the diary

const apptFields = (fd: FormData) => ({
  date: str(fd, "date"),
  time: str(fd, "time") || "09:00",
  kind: str(fd, "kind") || "MEETING",
  title: str(fd, "title"),
  durationMins: Number(fd.get("durationMins") ?? 30),
  location: str(fd, "location"),
  notes: str(fd, "notes"),
  contactName: str(fd, "contactName"),
  contactEmail: str(fd, "contactEmail"),
  contactPhone: str(fd, "contactPhone"),
  ownerId: str(fd, "ownerId"),
});

export async function createAppointment(_prev: unknown, fd: FormData): Promise<ActionResult> {
  const res = await send<{ id: string; cycleId: string | null }>("POST", "/appointments", {
    ...apptFields(fd),
    organizationId: str(fd, "organizationId"),
    cycleId: str(fd, "cycleId"),
    notify: fd.get("notify") === "on",
  });
  if ("error" in res) return res;
  refreshAppointments(res.data.cycleId);
  return { created: res.data.id };
}

export async function updateAppointment(id: string, _prev: unknown, fd: FormData): Promise<ActionResult> {
  const res = await send<{ cycleId: string | null }>("PUT", `/appointments/${id}`, apptFields(fd));
  if ("error" in res) return res;
  refreshAppointments(res.data.cycleId);
  return { saved: new Date().toISOString() };
}

/** Cancelling keeps the row; nothing here deletes. */
export async function setAppointmentStatus(id: string, status: string, reason = ""): Promise<ActionResult> {
  const res = await send<{ cycleId: string | null }>("POST", `/appointments/${id}/status`, { status, reason });
  if ("error" in res) return res;
  refreshAppointments(res.data.cycleId);
  return { ok: true };
}

// ==================================================== staff: the booking links

function linkFields(fd: FormData) {
  // Windows arrive as parallel day/from/to rows from the editor.
  const days = fd.getAll("windowDay").map(String);
  const froms = fd.getAll("windowFrom").map(String);
  const tos = fd.getAll("windowTo").map(String);
  return {
    name: str(fd, "name"),
    slug: str(fd, "slug"),
    purpose: str(fd, "purpose"),
    kind: str(fd, "kind") || "CALL",
    durationMins: Number(fd.get("durationMins") ?? 30),
    ownerId: str(fd, "ownerId"),
    windows: days.map((day, i) => ({ day: Number(day), from: froms[i] ?? "", to: tos[i] ?? "" })),
    noticeHours: Number(fd.get("noticeHours") ?? 24),
    horizonDays: Number(fd.get("horizonDays") ?? 21),
    location: str(fd, "location"),
    timeZone: str(fd, "timeZone"),
    createsLead: fd.get("createsLead") === "on",
    active: fd.get("active") === "on",
  };
}

export async function saveBookingLink(id: string | null, _prev: unknown, fd: FormData): Promise<ActionResult> {
  const res = id
    ? await send<{ id: string }>("PUT", `/booking-links/${id}`, linkFields(fd))
    : await send<{ id: string }>("POST", "/booking-links", linkFields(fd));
  if ("error" in res) return res;
  revalidatePath("/appointments", "layout");
  return id ? { saved: new Date().toISOString() } : { created: res.data.id };
}

export async function toggleBookingLink(id: string): Promise<ActionResult> {
  const res = await send("POST", `/booking-links/${id}/toggle`);
  if ("error" in res) return res;
  revalidatePath("/appointments", "layout");
  return { ok: true };
}

/** Kept if anything was ever booked through it — that history is the record. */
export async function deleteBookingLink(id: string): Promise<ActionResult> {
  const res = await send("DELETE", `/booking-links/${id}`);
  if ("error" in res) return res;
  revalidatePath("/appointments", "layout");
  return { ok: true };
}

// ================================================================= the public

/**
 * Book a slot on a public link. With a `cycleId` (the portal's own booking
 * form) it goes through the authenticated route, which checks the client owns
 * that cycle; without one it is anonymous.
 */
export async function bookSlot(body: string, slug: string, _prev: unknown, fd: FormData): Promise<ActionResult> {
  if (trapped(fd)) return { error: "Something went wrong. Please try again." };
  const cycleId = str(fd, "cycleId");
  const payload = {
    start: str(fd, "start"),
    contactName: str(fd, "contactName"),
    contactEmail: str(fd, "contactEmail"),
    contactPhone: str(fd, "contactPhone"),
    company: str(fd, "company"),
    notes: str(fd, "notes"),
    timeZone: str(fd, "timeZone"),
    standards: fd.getAll("standards").map(String),
    ...(cycleId ? { cycleId } : {}),
  };
  const res = await send<{ token: string; cycleId: string | null }>(
    "POST",
    cycleId ? `/portal/book/${body}/${slug}` : `/public/${body}/book/${slug}`,
    payload,
  );
  if ("error" in res) return res;
  refreshAppointments(res.data.cycleId);
  revalidatePath("/pipeline");
  // A client booking from the portal stays in the portal.
  if (cycleId) redirect(`/portal/${cycleId}/appointments?booked=1`);
  redirect(`/${body}/appointment/${res.data.token}`);
}

/** The booker's own cancel, from the link in their confirmation email. */
export async function cancelBooking(body: string, token: string, _prev: unknown, fd: FormData): Promise<ActionResult> {
  const res = await send<{ cycleId: string | null }>("POST", `/public/${body}/appointment/${token}/cancel`, {
    reason: str(fd, "reason"),
  });
  if ("error" in res) return res;
  refreshAppointments(res.data.cycleId);
  revalidatePath(`/${body}/appointment/${token}`);
  return { ok: true };
}

// ============================================================ client: the portal

export async function clientCancelAppointment(id: string, reason: string): Promise<ActionResult> {
  const res = await send<{ cycleId: string | null }>("POST", `/appointments/${id}/client-cancel`, { reason });
  if ("error" in res) return res;
  refreshAppointments(res.data.cycleId);
  return { ok: true };
}

export async function clientRescheduleAppointment(id: string, startIso: string): Promise<ActionResult> {
  const res = await send<{ cycleId: string | null }>("POST", `/appointments/${id}/client-reschedule`, { start: startIso });
  if ("error" in res) return res;
  refreshAppointments(res.data.cycleId);
  return { ok: true };
}

/**
 * The public new-lead form, posted without JavaScript in the loop: no action
 * state to render an error into, so a refusal redirects back with `?e=1`.
 */
export async function submitEnquiry(body: string, fd: FormData): Promise<void> {
  const thanks = `/${body}/enquire/thanks`;
  if (trapped(fd)) redirect(thanks);
  const res = await send("POST", `/public/${body}/enquire`, {
    name: str(fd, "name"),
    country: str(fd, "country"),
    sector: str(fd, "sector"),
    website: str(fd, "website"),
    contactName: str(fd, "contactName"),
    contactEmail: str(fd, "contactEmail"),
    contactPhone: str(fd, "contactPhone"),
    employees: Number(fd.get("employees") ?? 1) || 1,
    standards: fd.getAll("standards").map(String),
    message: str(fd, "message"),
    src: str(fd, "src"),
  });
  if ("error" in res) redirect(`/${body}/enquire?e=1`);
  revalidatePath("/pipeline");
  revalidatePath("/clients");
  redirect(thanks);
}

/**
 * The public appeals and complaints form (ISO 17021-1 §9.7, §9.8): anyone may
 * raise one without an account. The reference comes back on screen and by email.
 */
export async function submitPublicCase(body: string, _prev: unknown, fd: FormData): Promise<{ error?: string; reference?: string }> {
  if (trapped(fd)) return { reference: "received" };
  const res = await send<{ reference: string }>("POST", `/public/${body}/cases`, {
    kind: str(fd, "kind"),
    subject: str(fd, "subject"),
    description: str(fd, "description"),
    raisedByName: str(fd, "raisedByName"),
    raisedByEmail: str(fd, "raisedByEmail"),
    organizationName: str(fd, "organizationName"),
    certificateNumber: str(fd, "certificateNumber"),
  });
  if ("error" in res) return { error: res.error };
  revalidatePath("/cases");
  return { reference: res.data.reference };
}
