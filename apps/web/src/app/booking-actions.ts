"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma, withBody } from "@/lib/db";
import { bodyBySlug } from "@/lib/public-server";
import { bodySlug } from "@/lib/settings-server";
import { currentActor } from "@/lib/session";
import { log } from "@/lib/audit-log";
import { requireStaff } from "@/lib/portal-server";
import { isClient, ownsCycle } from "@/lib/portal";
import { refreshCycle } from "@/lib/refresh";
import { mintToken } from "@/lib/payments/provider";
import { createLead, findOrganizationByEmail } from "@/lib/lead-server";
import { appointmentUrl } from "@/lib/routes";
import { dateTimeIn, instantOf, isValidZone, safeZone, zoneOffsetLabel } from "@/lib/timezone";
import { bodyZone, displayZone, linkZone } from "@/lib/timezone-server";
import { isOffered, linkSlug, minutesOf, normaliseWindows, type Busy } from "@/lib/booking";
import { APPOINTMENT_KINDS } from "@iinone/core/domain";
import { renderAppointmentEmail } from "@/lib/email/render";
import { sendEmail } from "@/lib/email/send";
import type { ActionResult } from "@/lib/action-result";

/**
 * Appointments, booking links, and the two public doors: /book/[slug] and
 * /enquire.
 *
 * Everything above the "public" rule is staff-only and says so on its first
 * line. Everything below it is reachable by anyone with the URL, so it validates
 * rather than trusts: the posted time is checked against the slots the link
 * would have offered, not against what the browser claims was on screen.
 */

const ACTIVE = ["REQUESTED", "CONFIRMED"];

const refreshAppointments = (cycleId?: string | null) => {
  revalidatePath("/appointments");
  revalidatePath("/clients", "layout");
  if (cycleId) refreshCycle(cycleId);
};

/** Everything already in the way of a new booking through this link. */
async function busyFor(link: { id: string; ownerId: string | null }, exclude?: string): Promise<Busy[]> {
  const rows = await prisma.appointment.findMany({
    // An owned link is blocked by that person's whole diary; an unowned one only
    // by its own bookings, since anybody free can take it.
    where: {
      status: { in: ACTIVE },
      start: { gte: new Date() },
      ...(exclude ? { id: { not: exclude } } : {}),
      ...(link.ownerId ? { ownerId: link.ownerId } : { bookingLinkId: link.id }),
    },
    select: { start: true, durationMins: true },
  });
  return rows;
}

/** The confirmation, sent best-effort: a mail failure must not lose a booking. */
async function confirmByEmail(appointmentId: string, cancelled = false) {
  const appt = await prisma.appointment.findUniqueOrThrow({
    where: { id: appointmentId },
    include: { owner: true, organization: true },
  });
  const to = appt.contactEmail || appt.organization?.contactEmail || "";
  if (!to) return;

  // Their clock, not ours: a client in Lagos who booked "14:00" must not be
  // sent a confirmation saying 19:00 because that is what the office reads.
  const zone = safeZone(appt.timeZone, await bodyZone());

  await sendEmail({
    to,
    kind: "APPOINTMENT",
    message: renderAppointmentEmail(
      {
        title: appt.title,
        kindLabel: APPOINTMENT_KINDS[appt.kind as keyof typeof APPOINTMENT_KINDS] ?? "Appointment",
        when: `${dateTimeIn(zone, appt.start)} (${zoneOffsetLabel(zone, appt.start)})`,
        zone: zone.replace(/_/g, " "),
        durationMins: appt.durationMins,
        location: appt.location,
        withWhom: appt.owner?.name ?? "",
        contactName: appt.contactName || appt.organization?.contactName || "",
      },
      appointmentUrl(await bodySlug(), appt.token),
      cancelled,
    ),
  });
}

// ============================================================ staff: the diary

/**
 * A date and a time typed into a form are a *wall clock* reading, and they are
 * read in the clock of whoever typed them. Turning them into an instant with
 * `new Date("2026-09-20T14:30")` would use the server's zone instead — which is
 * how a meeting booked at half two in Dhaka lands at half two in Frankfurt.
 */
async function apptFields(formData: FormData) {
  const zone = await displayZone();
  const [y, m, d] = String(formData.get("date") ?? "").split("-").map(Number);
  const minutes = minutesOf(String(formData.get("time") ?? "09:00")) ?? 540;
  const valid = Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d);

  return {
    kind: String(formData.get("kind") ?? "MEETING"),
    title: String(formData.get("title") ?? "").trim(),
    start: valid ? instantOf(zone, y, m, d, minutes) : new Date(NaN),
    durationMins: Math.max(5, Number(formData.get("durationMins") ?? 30)),
    location: String(formData.get("location") ?? ""),
    notes: String(formData.get("notes") ?? ""),
    contactName: String(formData.get("contactName") ?? ""),
    contactEmail: String(formData.get("contactEmail") ?? ""),
    contactPhone: String(formData.get("contactPhone") ?? ""),
    ownerId: String(formData.get("ownerId") ?? "") || null,
    timeZone: zone,
  };
}

export async function createAppointment(_prev: unknown, formData: FormData): Promise<ActionResult> {
  await requireStaff();
  const fields = await apptFields(formData);
  if (Number.isNaN(fields.start.getTime())) return { error: "Pick a date and time." };

  const organizationId = String(formData.get("organizationId") ?? "") || null;
  const cycleId = String(formData.get("cycleId") ?? "") || null;

  const appt = await prisma.appointment.create({
    data: {
      ...fields,
      organizationId,
      cycleId,
      status: "CONFIRMED",
      token: await mintToken(),
    },
  });

  if (cycleId) await log(cycleId, `Appointment booked for ${appt.start.toISOString()}`);
  if (formData.get("notify") === "on") await confirmByEmail(appt.id);
  refreshAppointments(cycleId);
  return { created: appt.id };
}

export async function updateAppointment(id: string, _prev: unknown, formData: FormData): Promise<ActionResult> {
  await requireStaff();
  const fields = await apptFields(formData);
  if (Number.isNaN(fields.start.getTime())) return { error: "Pick a date and time." };

  const appt = await prisma.appointment.update({ where: { id }, data: fields });
  refreshAppointments(appt.cycleId);
  return { saved: new Date().toISOString() };
}

/**
 * The whole lifecycle in one action. Cancelling keeps the row: a client who
 * asks "when did we agree to meet, and who called it off" has to be answerable,
 * so nothing here deletes.
 */
export async function setAppointmentStatus(id: string, status: string, reason = ""): Promise<ActionResult> {
  await requireStaff();
  if (!["REQUESTED", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"].includes(status))
    return { error: "Not a valid appointment status." };

  const actor = await currentActor();
  const appt = await prisma.appointment.update({
    where: { id },
    data: {
      status,
      cancelReason: status === "CANCELLED" ? reason : "",
      cancelledAt: status === "CANCELLED" ? new Date() : null,
    },
  });
  if (appt.cycleId) await log(appt.cycleId, `Appointment ${status.toLowerCase()} by ${actor.name}`);
  if (status === "CANCELLED") await confirmByEmail(appt.id, true);

  refreshAppointments(appt.cycleId);
  return { ok: true };
}

// ==================================================== staff: the booking links

function linkFields(formData: FormData) {
  // Windows arrive as parallel day/from/to rows from the editor. A row missing
  // a time is a row the user left blank, not an error worth refusing the save.
  const days = formData.getAll("windowDay").map(String);
  const froms = formData.getAll("windowFrom").map(String);
  const tos = formData.getAll("windowTo").map(String);
  const windows = normaliseWindows(
    days.map((day, i) => ({ day: Number(day), from: froms[i], to: tos[i] })),
  );

  return {
    name: String(formData.get("name") ?? "").trim() || "Untitled link",
    purpose: String(formData.get("purpose") ?? ""),
    kind: String(formData.get("kind") ?? "CALL"),
    durationMins: Math.max(5, Number(formData.get("durationMins") ?? 30)),
    ownerId: String(formData.get("ownerId") ?? "") || null,
    availability: JSON.stringify(windows),
    noticeHours: Math.max(0, Number(formData.get("noticeHours") ?? 24)),
    horizonDays: Math.min(120, Math.max(1, Number(formData.get("horizonDays") ?? 21))),
    location: String(formData.get("location") ?? ""),
    // Blank inherits the body's. A zone we do not recognise would silently make
    // every office hour on the public page mean UTC, so it is refused.
    timeZone: (() => {
      const zone = String(formData.get("timeZone") ?? "").trim();
      return !zone || isValidZone(zone) ? zone : "";
    })(),
    createsLead: formData.get("createsLead") === "on",
    active: formData.get("active") === "on",
  };
}

export async function saveBookingLink(id: string | null, _prev: unknown, formData: FormData): Promise<ActionResult> {
  await requireStaff();
  const fields = linkFields(formData);

  if (id) {
    await prisma.bookingLink.update({ where: { id }, data: fields });
    revalidatePath("/appointments", "layout");
    return { saved: new Date().toISOString() };
  }

  // The slug is the URL people paste around, so it is minted once from the name
  // and then left alone — renaming a link must not break a printed card.
  const base = linkSlug(String(formData.get("slug") || fields.name));
  let slug = base;
  for (let n = 2; await prisma.bookingLink.findUnique({ where: { slug } }); n += 1) slug = `${base}-${n}`;

  const link = await prisma.bookingLink.create({ data: { ...fields, slug } });
  await log(null, `Booking link created: ${link.name}`, "", "", `/${await bodySlug()}/book/${link.slug}`);
  revalidatePath("/appointments", "layout");
  return { created: link.id };
}

export async function toggleBookingLink(id: string): Promise<ActionResult> {
  await requireStaff();
  const link = await prisma.bookingLink.findUniqueOrThrow({ where: { id } });
  await prisma.bookingLink.update({ where: { id }, data: { active: !link.active } });
  // A closed link is a public page going dark, so the record has to be able to
  // answer who closed it — without this, a dead /book/ URL has no explanation.
  await log(
    null,
    `Booking link ${link.active ? "stopped taking" : "reopened for"} bookings: ${link.name}`,
    "",
    "",
    `/${await bodySlug()}/book/${link.slug}`,
  );
  revalidatePath("/appointments", "layout");
  return { ok: true };
}

/** Kept if anything was ever booked through it — that history is the record. */
export async function deleteBookingLink(id: string): Promise<ActionResult> {
  await requireStaff();
  const booked = await prisma.appointment.count({ where: { bookingLinkId: id } });
  if (booked > 0)
    return {
      error: `${booked} appointment(s) came through this link, so it is switched off rather than deleted.`,
    };

  await prisma.bookingLink.delete({ where: { id } });
  revalidatePath("/appointments", "layout");
  return { ok: true };
}

// ================================================================= the public
/*
  Below this line nothing is authenticated. Each action re-derives what it is
  allowed to write from the slug or token in the URL, validates the payload, and
  writes the narrowest possible row. A hidden `nickname` field is the spam trap:
  a person never sees it, and a bot fills every field it finds.
*/

const trapped = (formData: FormData) => String(formData.get("nickname") ?? "").length > 0;

const clean = (formData: FormData, key: string, max = 200) =>
  String(formData.get(key) ?? "").trim().slice(0, max);

/**
 * Book a slot on a public link.
 *
 * `cycleId` is honoured only for the client whose portal it belongs to, so a
 * stranger cannot attach a meeting to somebody else's certification by posting
 * an id they guessed.
 */
export async function bookSlot(
  body: string,
  slug: string,
  _prev: unknown,
  formData: FormData,
): Promise<ActionResult> {
  if (trapped(formData)) return { error: "Something went wrong. Please try again." };
  const tenant = await bodyBySlug(body);
  return withBody(tenant.id, async () => {

  const link = await prisma.bookingLink.findUnique({ where: { slug } });
  if (!link || !link.active) return { error: "This booking page is no longer taking appointments." };

  const start = new Date(String(formData.get("start") ?? ""));
  if (Number.isNaN(start.getTime())) return { error: "Choose a time." };

  const name = clean(formData, "contactName", 120);
  const email = clean(formData, "contactEmail", 160);
  if (!name || !email.includes("@")) return { error: "We need a name and an email address." };

  // The offer is recomputed here rather than read from the form: between the
  // page rendering and this POST, somebody else may have taken the slot. The
  // link's own zone is resolved server-side too — a posted zone decides how the
  // booker is *written to*, never which instants they are allowed to take.
  const zone = await linkZone(link);
  if (!isOffered({ ...link, timeZone: zone }, start, { busy: await busyFor(link) }))
    return { error: "That time is not available. Please choose another." };

  const clash = await prisma.appointment.findFirst({
    where: { bookingLinkId: link.id, contactEmail: email, status: { in: ACTIVE }, start: { gte: new Date() } },
  });
  if (clash) return { error: "You already have a booking with us. Check your email for the link to it." };

  // Attach to the client's own certification when the portal made the booking.
  let cycleId: string | null = null;
  let organizationId: string | null = null;
  const requestedCycle = String(formData.get("cycleId") ?? "");
  if (requestedCycle) {
    const actor = await currentActor();
    const cycle = await prisma.certificationCycle.findUnique({ where: { id: requestedCycle } });
    if (!cycle || !isClient(actor.roles) || !ownsCycle(actor, cycle)) return { error: "Not permitted." };
    cycleId = cycle.id;
    organizationId = cycle.organizationId;
  } else {
    const known = await findOrganizationByEmail(email);
    if (known) {
      organizationId = known.id;
    } else if (link.createsLead) {
      const created = await createLead({
        name: clean(formData, "company", 160) || name,
        contactName: name,
        contactEmail: email,
        contactPhone: clean(formData, "contactPhone", 40),
        source: `Booked ${link.name}`,
        standards: formData.getAll("standards").map(String),
        ownerId: link.ownerId,
        nextAction: `Hold the ${link.name.toLowerCase()}`,
        nextActionAt: start,
        via: `via the public booking page /${tenant.slug}/book/${link.slug}`,
      });
      organizationId = created.org.id;
      cycleId = created.cycle.id;
    }
  }

  const appt = await prisma.appointment.create({
    data: {
      bookingLinkId: link.id,
      organizationId,
      cycleId,
      ownerId: link.ownerId,
      kind: link.kind,
      title: link.name,
      start,
      durationMins: link.durationMins,
      status: "CONFIRMED",
      location: link.location,
      notes: clean(formData, "notes", 2000),
      contactName: name,
      contactEmail: email,
      contactPhone: clean(formData, "contactPhone", 40),
      timeZone: safeZone(clean(formData, "timeZone", 64), zone),
      token: await mintToken(),
    },
  });

  await confirmByEmail(appt.id);
  refreshAppointments(cycleId);
  revalidatePath("/pipeline");
  // A client booking from the portal stays in the portal.
  if (requestedCycle && cycleId) {
    await log(cycleId, `Appointment booked: ${link.name}`);
    redirect(`/portal/${cycleId}/appointments?booked=1`);
  }
  redirect(`/${tenant.slug}/appointment/${appt.token}`);
  });
}

/** The booker's own cancel, from the link in their confirmation email. */
export async function cancelBooking(
  body: string,
  token: string,
  _prev: unknown,
  formData: FormData,
): Promise<ActionResult> {
  const tenant = await bodyBySlug(body);
  return withBody(tenant.id, async () => {
  const appt = await prisma.appointment.findUnique({ where: { token } });
  if (!appt) return { error: "This booking could not be found." };
  if (appt.status === "CANCELLED") return { ok: true };

  await prisma.appointment.update({
    where: { token },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      cancelReason: clean(formData, "reason", 500) || "Cancelled by the client",
    },
  });
  if (appt.cycleId)
    await prisma.auditLog.create({
      data: {
        cycleId: appt.cycleId,
        organizationId: appt.organizationId,
        action: "Appointment cancelled by the client",
        detail: `was ${appt.start.toISOString()}`,
      },
    });

  await confirmByEmail(appt.id, true);
  refreshAppointments(appt.cycleId);
  revalidatePath(`/${tenant.slug}/appointment/${token}`);
  return { ok: true };
  });
}

// ============================================================ client: the portal

/** The signed-in client's own appointment, or a refusal. */
async function ownAppointment(id: string) {
  const actor = await currentActor();
  const appt = await prisma.appointment.findUnique({ where: { id }, include: { link: true } });
  if (!appt || !isClient(actor.roles) || !ownsCycle(actor, { organizationId: appt.organizationId ?? "" }))
    return null;
  return { actor, appt };
}

export async function clientCancelAppointment(id: string, reason: string): Promise<ActionResult> {
  const own = await ownAppointment(id);
  if (!own) return { error: "Not permitted." };
  const { actor, appt } = own;
  if (!ACTIVE.includes(appt.status) || appt.start < new Date())
    return { error: "Only an upcoming appointment can be cancelled." };

  await prisma.appointment.update({
    where: { id },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      cancelReason: reason.trim().slice(0, 500) || `Cancelled by ${actor.name}`,
    },
  });
  if (appt.cycleId) await log(appt.cycleId, `Appointment cancelled by ${actor.name} (client)`);
  await confirmByEmail(id, true);
  refreshAppointments(appt.cycleId);
  return { ok: true };
}

/**
 * Move a booking to another offered slot. Checked exactly as a new booking is,
 * with this appointment's own time taken out of the way.
 */
export async function clientRescheduleAppointment(id: string, startIso: string): Promise<ActionResult> {
  const own = await ownAppointment(id);
  if (!own) return { error: "Not permitted." };
  const { actor, appt } = own;
  if (!ACTIVE.includes(appt.status) || appt.start < new Date())
    return { error: "Only an upcoming appointment can be moved." };
  if (!appt.link || !appt.link.active)
    return { error: "This meeting was arranged by hand. Contact us to move it." };

  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return { error: "Choose a new time." };
  const zone = await linkZone(appt.link);
  if (!isOffered({ ...appt.link, timeZone: zone }, start, { busy: await busyFor(appt.link, id) }))
    return { error: "That time has just been taken. Please choose another." };

  await prisma.appointment.update({ where: { id }, data: { start, status: "CONFIRMED" } });
  if (appt.cycleId)
    await log(appt.cycleId, `Appointment moved by ${actor.name} (client) from ${dateTimeIn(zone, appt.start)} to ${dateTimeIn(zone, start)}`);
  await confirmByEmail(id);
  refreshAppointments(appt.cycleId);
  return { ok: true };
}

/**
 * The public new-lead form. One stable URL, `src` recording where the link was
 * shared, and the resulting lead lands in the first column of the sales board
 * like any other — the board is the triage queue, so there is no second inbox
 * for somebody to forget to check.
 */
export async function submitEnquiry(body: string, formData: FormData): Promise<void> {
  const tenant = await bodyBySlug(body);
  const thanks = `/${tenant.slug}/enquire/thanks`;
  if (trapped(formData)) redirect(thanks);
  await withBody(tenant.id, async () => {

  const name = clean(formData, "name", 160);
  const contactEmail = clean(formData, "contactEmail", 160);
  // Redirect rather than return: this form is posted directly, without
  // JavaScript in the loop, so there is no action state to render an error into.
  if (!name || !contactEmail.includes("@")) redirect(`/${tenant.slug}/enquire?e=1`);

  const known = await findOrganizationByEmail(contactEmail);
  if (known) {
    // Already on file: record the approach against them instead of opening a
    // duplicate organisation the sales team would have to merge by hand.
    await prisma.auditLog.create({
      data: {
        organizationId: known.id,
        action: "Repeat website enquiry",
        detail: `${known.name} — ${clean(formData, "message", 2000)}`,
      },
    });
    redirect(thanks);
  }

  await createLead({
    name,
    country: clean(formData, "country", 80),
    sector: clean(formData, "sector", 120),
    website: clean(formData, "website", 200),
    contactName: clean(formData, "contactName", 120),
    contactEmail,
    contactPhone: clean(formData, "contactPhone", 40),
    employees: Number(formData.get("employees") ?? 1),
    standards: formData.getAll("standards").map(String),
    scopeStatement: clean(formData, "message", 2000),
    source: clean(formData, "src", 80) || "Website enquiry",
    nextAction: "Acknowledge the enquiry",
    nextActionAt: new Date(Date.now() + 86_400_000),
    via: "via the public enquiry form",
  });

  revalidatePath("/pipeline");
  revalidatePath("/clients");
  });
  redirect(thanks);
}
