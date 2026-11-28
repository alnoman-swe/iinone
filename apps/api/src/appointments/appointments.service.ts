import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { isOffered, linkSlug, overlaps, minutesOf, normaliseWindows, openSlots, type Busy } from "@iinone/core/booking";
import { APPOINTMENT_KINDS } from "@iinone/core/domain";
import { renderAppointmentEmail } from "@iinone/core/email-render";
import { issuerOf } from "@iinone/core/issuer";
import { mintToken } from "@iinone/core/payments";
import { isClient, ownsCycle } from "@iinone/core/portal";
import { appointmentUrl } from "@iinone/core/routes";
import { DAY_MS, DEFAULT_ZONE, dateTimeIn, instantOf, isValidZone, safeZone, todayIn, zoneOffsetLabel } from "@iinone/core/timezone";
import type { Actor } from "../auth/auth.guard.js";
import { EmailService } from "../email/email.service.js";
import { LeadsService } from "../leads/leads.service.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";

/**
 * Appointments, booking links, and the two public doors: /book/[slug] and
 * /enquire. The public half validates rather than trusts: a posted time is
 * checked against the slots the link would have offered, never against what
 * the browser claims was on screen.
 */

const ACTIVE = ["REQUESTED", "CONFIRMED"];
const STATUSES = ["REQUESTED", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"];
const cut = (v: string | undefined, max: number) => (v ?? "").trim().slice(0, max);

export type ApptInput = {
  date?: string;
  time?: string;
  kind?: string;
  title?: string;
  durationMins?: number;
  location?: string;
  notes?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  ownerId?: string;
  organizationId?: string;
  cycleId?: string;
  notify?: boolean;
};

export type LinkInput = {
  name?: string;
  slug?: string;
  purpose?: string;
  kind?: string;
  durationMins?: number;
  ownerId?: string;
  windows?: { day: number; from: string; to: string }[];
  noticeHours?: number;
  horizonDays?: number;
  location?: string;
  timeZone?: string;
  createsLead?: boolean;
  active?: boolean;
};

export type BookingInput = {
  start: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  company?: string;
  notes?: string;
  timeZone?: string;
  standards?: string[];
  cycleId?: string;
};

export type EnquiryInput = {
  name?: string;
  country?: string;
  sector?: string;
  website?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  employees?: number;
  standards?: string[];
  message?: string;
  src?: string;
};

type OfferLink = {
  id: string;
  ownerId: string | null;
  durationMins: number;
  availability: string;
  noticeHours: number;
  horizonDays: number;
  timeZone: string;
};

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly leads: LeadsService,
  ) {}

  /** Where the office is: what office hours mean. */
  async bodyZone(db: ScopedPrisma) {
    const body = await db.certificationBody.findFirst({ select: { timeZone: true } });
    return safeZone(body?.timeZone, DEFAULT_ZONE);
  }

  /** The signed-in person's clock, falling back to the body's. */
  async zones(actor: Actor) {
    const officeZone = await this.bodyZone(this.prisma.scoped(actor.bodyId));
    return { zone: safeZone(actor.timeZone, officeZone), officeZone };
  }

  /** Everything already in the way of a booking through this link. */
  private busyFor(db: ScopedPrisma, link: { id: string; ownerId: string | null }, exclude?: string): Promise<Busy[]> {
    // An owned link is blocked by that person's whole diary; an unowned one only by its own bookings.
    return db.appointment.findMany({
      where: {
        status: { in: ACTIVE },
        // A meeting already under way still blocks the rest of its slot; overlaps() decides.
        start: { gte: new Date(Date.now() - DAY_MS) },
        ...(exclude ? { id: { not: exclude } } : {}),
        ...(link.ownerId ? { ownerId: link.ownerId } : { bookingLinkId: link.id }),
      },
      select: { start: true, durationMins: true },
    });
  }

  /** Every free instant this link would offer, as ISO strings, plus its own zone. */
  async offeredSlots(db: ScopedPrisma, link: OfferLink, exclude?: string) {
    const now = new Date();
    const busy = await this.busyFor(db, link, exclude);
    const zone = safeZone(link.timeZone, await this.bodyZone(db));
    return { zone, slots: openSlots({ ...link, timeZone: zone }, { busy, now }).map((s) => s.start.toISOString()) };
  }

  /** The confirmation, sent best-effort: a mail failure must not lose a booking. */
  private async confirmByEmail(db: ScopedPrisma, bodyId: string, appointmentId: string, cancelled = false) {
    const appt = await db.appointment.findUniqueOrThrow({ where: { id: appointmentId }, include: { owner: true, organization: true } });
    const to = appt.contactEmail || appt.organization?.contactEmail || "";
    if (!to) return;
    // Their clock, not ours: a booker in Lagos who chose "14:00" is told 14:00.
    const zone = safeZone(appt.timeZone, await this.bodyZone(db));
    const body = await db.certificationBody.findFirstOrThrow();
    const issuer = issuerOf(body);
    await this.email.send(bodyId, {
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
          issuerName: issuer.name,
          issuerFooter: issuer.footer,
        },
        appointmentUrl(body.slug, appt.token),
        cancelled,
      ),
    });
  }

  private log(db: ScopedPrisma, actorId: string | null, cycleId: string, action: string, detail = "") {
    return db.auditLog.create({ data: { cycleId, actorId, action, detail } });
  }

  async diary(actor: Actor) {
    const db = this.prisma.scoped(actor.bodyId);
    const [appointments, users, zones, organizations, cycles] = await Promise.all([
      db.appointment.findMany({
        orderBy: { start: "asc" },
        take: 300,
        include: {
          owner: { select: { id: true, name: true } },
          organization: { select: { id: true, name: true } },
          cycle: { select: { id: true, reference: true } },
          link: { select: { name: true } },
        },
      }),
      db.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, roles: true } }),
      this.zones(actor),
      // What the new-appointment sheet can attach a meeting to.
      db.organization.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
      db.certificationCycle.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, reference: true, organizationId: true } }),
    ]);
    return { appointments, users, ...zones, organizations, cycles };
  }

  async links(actor: Actor) {
    const db = this.prisma.scoped(actor.bodyId);
    const [links, users, body, { officeZone }] = await Promise.all([
      db.bookingLink.findMany({
        orderBy: { createdAt: "asc" },
        include: { owner: { select: { name: true } }, _count: { select: { appointments: true } } },
      }),
      db.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, roles: true } }),
      db.certificationBody.findFirstOrThrow({ select: { slug: true } }),
      this.zones(actor),
    ]);
    return { links, users, slug: body.slug, officeZone };
  }

  /**
   * A date and a time typed into a form are a wall-clock reading in the clock
   * of whoever typed them — never the server's.
   */
  private async fields(actor: Actor, db: ScopedPrisma, f: ApptInput) {
    const { zone } = await this.zones(actor);
    const [y, m, d] = (f.date ?? "").split("-").map(Number);
    const minutes = minutesOf(f.time ?? "09:00") ?? 540;
    const valid = Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d);
    const start = valid ? instantOf(zone, y, m, d, minutes) : new Date(NaN);
    if (Number.isNaN(start.getTime())) throw new BadRequestException("Pick a date and time.");
    if (f.ownerId) await db.user.findUniqueOrThrow({ where: { id: f.ownerId }, select: { id: true } });
    return {
      kind: f.kind || "MEETING",
      title: (f.title ?? "").trim(),
      start,
      durationMins: Math.max(5, Number(f.durationMins ?? 30)),
      location: f.location ?? "",
      notes: f.notes ?? "",
      contactName: f.contactName ?? "",
      contactEmail: f.contactEmail ?? "",
      contactPhone: f.contactPhone ?? "",
      ownerId: f.ownerId || null,
      timeZone: zone,
    };
  }

  async create(actor: Actor, f: ApptInput) {
    const db = this.prisma.scoped(actor.bodyId);
    const fields = await this.fields(actor, db, f);
    let organizationId = f.organizationId || null;
    const cycleId = f.cycleId || null;
    if (organizationId) await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { id: true } });
    if (cycleId) {
      // The cycle decides the client: another organisation would see, and could cancel, this meeting.
      const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { organizationId: true } });
      if (organizationId && organizationId !== cycle.organizationId) throw new BadRequestException("That cycle belongs to another client.");
      organizationId = cycle.organizationId;
    }
    const appt = await db.appointment.create({
      data: { ...fields, organizationId, cycleId, status: "CONFIRMED", token: await mintToken() },
    });
    if (cycleId) await this.log(db, actor.id, cycleId, `Appointment booked for ${appt.start.toISOString()}`);
    if (f.notify) await this.confirmByEmail(db, actor.bodyId, appt.id);
    return { id: appt.id, cycleId };
  }

  async update(actor: Actor, id: string, f: ApptInput) {
    const db = this.prisma.scoped(actor.bodyId);
    const appt = await db.appointment.update({ where: { id }, data: await this.fields(actor, db, f) });
    return { cycleId: appt.cycleId };
  }

  /** Cancelling keeps the row: "who called it off, and when" has to stay answerable. */
  async setStatus(actor: Actor, id: string, status: string, reason = "") {
    if (!STATUSES.includes(status)) throw new BadRequestException("Not a valid appointment status.");
    const db = this.prisma.scoped(actor.bodyId);
    const appt = await db.appointment.update({
      where: { id },
      data: { status, cancelReason: status === "CANCELLED" ? reason : "", cancelledAt: status === "CANCELLED" ? new Date() : null },
    });
    if (appt.cycleId) await this.log(db, actor.id, appt.cycleId, `Appointment ${status.toLowerCase()} by ${actor.name}`);
    if (status === "CANCELLED") await this.confirmByEmail(db, actor.bodyId, appt.id, true);
    return { cycleId: appt.cycleId };
  }

  private linkData(f: LinkInput) {
    const zone = (f.timeZone ?? "").trim();
    return {
      name: f.name?.trim() || "Untitled link",
      purpose: f.purpose ?? "",
      kind: f.kind || "CALL",
      durationMins: Math.max(5, Number(f.durationMins ?? 30)),
      ownerId: f.ownerId || null,
      availability: JSON.stringify(normaliseWindows(f.windows ?? [])),
      noticeHours: Math.max(0, Number(f.noticeHours ?? 24)),
      horizonDays: Math.min(120, Math.max(1, Number(f.horizonDays ?? 21))),
      location: f.location ?? "",
      // Blank inherits the body's; an unknown zone would make every office hour mean UTC.
      timeZone: !zone || isValidZone(zone) ? zone : "",
      createsLead: Boolean(f.createsLead),
      active: Boolean(f.active),
    };
  }

  async saveLink(actor: Actor, id: string | null, f: LinkInput) {
    const db = this.prisma.scoped(actor.bodyId);
    const data = this.linkData(f);
    if (data.ownerId) await db.user.findUniqueOrThrow({ where: { id: data.ownerId }, select: { id: true } });
    if (id) {
      await db.bookingLink.update({ where: { id }, data });
      return { id };
    }
    // Minted once from the name, then left alone: renaming must not break a printed card.
    // Slugs are globally unique, so the free-slug check reads across every body.
    const base = linkSlug(f.slug || data.name);
    let slug = base;
    for (let n = 2; await this.prisma.bookingLink.findUnique({ where: { slug }, select: { id: true } }); n += 1) slug = `${base}-${n}`;
    const link = await db.bookingLink.create({ data: { ...data, slug } });
    const body = await db.certificationBody.findFirstOrThrow({ select: { slug: true } });
    await db.auditLog.create({
      data: { actorId: actor.id, action: `Booking link created: ${link.name}`, detail: `/${body.slug}/book/${link.slug}` },
    });
    return { id: link.id, created: true };
  }

  async toggleLink(actor: Actor, id: string) {
    const db = this.prisma.scoped(actor.bodyId);
    const link = await db.bookingLink.findUniqueOrThrow({ where: { id } });
    await db.bookingLink.update({ where: { id }, data: { active: !link.active } });
    // A closed link is a public page going dark: the record must say who closed it.
    const body = await db.certificationBody.findFirstOrThrow({ select: { slug: true } });
    await db.auditLog.create({
      data: {
        actorId: actor.id,
        action: `Booking link ${link.active ? "stopped taking" : "reopened for"} bookings: ${link.name}`,
        detail: `/${body.slug}/book/${link.slug}`,
      },
    });
  }

  /** Kept if anything was ever booked through it — that history is the record. */
  async deleteLink(actor: Actor, id: string) {
    const db = this.prisma.scoped(actor.bodyId);
    const booked = await db.appointment.count({ where: { bookingLinkId: id } });
    if (booked > 0)
      throw new BadRequestException(`${booked} appointment(s) came through this link, so it is switched off rather than deleted.`);
    await db.bookingLink.delete({ where: { id } });
  }

  /** The tenant a public URL belongs to; a slug nobody owns is a 404, not a guess. */
  private async bySlug(slug: string) {
    const body = await this.prisma.certificationBody.findUnique({ where: { slug } });
    if (!body) throw new NotFoundException();
    return { body, db: this.prisma.scoped(body.id) };
  }

  /** What a public page may know about the body: what it prints on documents anyway. */
  async publicBody(slug: string) {
    const { body, db } = await this.bySlug(slug);
    const enquiryLink = await db.bookingLink.findFirst({
      where: { active: true, createsLead: true },
      orderBy: { createdAt: "asc" },
      select: { slug: true, name: true, purpose: true },
    });
    return { slug: body.slug, issuer: issuerOf(body), enquiryLink };
  }

  /**
   * Public certificate check (FR-CERT-3). Only what is printed on the
   * certificate itself; an unknown number is a 404, same as a foreign one.
   */
  async verifyCertificate(slug: string, number: string) {
    const { body, db } = await this.bySlug(slug);
    const cert = await db.certificate.findFirst({
      // Typed in by hand off a framed copy, so case is forgiven.
      where: { number: { equals: number.trim(), mode: "insensitive" } },
      select: {
        number: true, schemes: true, scope: true, issueDate: true, expiryDate: true, status: true, version: true,
        cycle: { select: { organization: { select: { name: true } } } },
      },
    });
    if (!cert) throw new NotFoundException("No certificate with that number.");
    const { cycle, ...rest } = cert;
    // Same rule as the expiry sweep: lapsed from the start of its expiry date at the office.
    const lapsed = rest.status === "ACTIVE" && rest.expiryDate <= todayIn(safeZone(body.timeZone));
    return { ...rest, status: lapsed ? "EXPIRED" : rest.status, organization: cycle.organization.name, issuer: issuerOf(body) };
  }

  async bookingPage(bodySlug: string, slug: string) {
    const { db } = await this.bySlug(bodySlug);
    const link = await db.bookingLink.findUnique({ where: { slug }, include: { owner: { select: { name: true } } } });
    if (!link || !link.active) return { link: null, slots: [] as string[], zone: DEFAULT_ZONE };
    return { link, ...(await this.offeredSlots(db, link)) };
  }

  /**
   * Book a slot on a public link. `actor` is set only for the portal: a cycle id
   * is honoured for the client who owns it, and nobody else.
   */
  async book(bodySlug: string, slug: string, f: BookingInput, actor?: Actor) {
    const { body, db } = await this.bySlug(bodySlug);
    if (actor && actor.bodyId !== body.id) throw new ForbiddenException();
    const link = await db.bookingLink.findUnique({ where: { slug } });
    if (!link || !link.active) throw new BadRequestException("This booking page is no longer taking appointments.");

    const start = new Date(f.start);
    if (Number.isNaN(start.getTime())) throw new BadRequestException("Choose a time.");
    const name = cut(f.contactName, 120);
    const email = cut(f.contactEmail, 160);
    if (!name || !email.includes("@")) throw new BadRequestException("We need a name and an email address.");

    // Recomputed here, not read from the form: somebody may have taken the slot
    // since the page rendered. A posted zone decides how the booker is written
    // to, never which instants they may take.
    const zone = safeZone(link.timeZone, await this.bodyZone(db));
    if (!isOffered({ ...link, timeZone: zone }, start, { busy: await this.busyFor(db, link) }))
      throw new BadRequestException("That time is not available. Please choose another.");

    const clash = await db.appointment.findFirst({
      where: { bookingLinkId: link.id, contactEmail: email, status: { in: ACTIVE }, start: { gte: new Date() } },
    });
    if (clash) throw new BadRequestException("You already have a booking with us. Check your email for the link to it.");

    let cycleId: string | null = null;
    let organizationId: string | null = null;
    if (f.cycleId) {
      const cycle = await db.certificationCycle.findUnique({ where: { id: f.cycleId } });
      if (!cycle || !actor || !isClient(actor.roles) || !ownsCycle(actor, cycle)) throw new ForbiddenException();
      cycleId = cycle.id;
      organizationId = cycle.organizationId;
    } else {
      const is = { equals: email, mode: "insensitive" as const };
      const known = await db.organization.findFirst({ where: { OR: [{ contactEmail: is }, { billingEmail: is }] }, select: { id: true } });
      if (known) {
        organizationId = known.id;
      } else if (link.createsLead) {
        const created = await this.leads.createLead(db, {
          name: cut(f.company, 160) || name,
          contactName: name,
          contactEmail: email,
          contactPhone: cut(f.contactPhone, 40),
          source: `Booked ${link.name}`,
          standards: f.standards ?? [],
          ownerId: link.ownerId,
          nextAction: `Hold the ${link.name.toLowerCase()}`,
          // A calendar date: the office's date of the meeting, not its instant.
          nextActionAt: todayIn(await this.bodyZone(db), start),
          via: `via the public booking page /${body.slug}/book/${link.slug}`,
        });
        organizationId = created.org.id;
        cycleId = created.cycle.id;
      }
    }

    const appt = await db.appointment.create({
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
        notes: cut(f.notes, 2000),
        contactName: name,
        contactEmail: email,
        contactPhone: cut(f.contactPhone, 40),
        timeZone: safeZone(cut(f.timeZone, 64), zone),
        token: await mintToken(),
      },
    });
    // Two bookers can pass isOffered() at once. Both rows now exist, so both
    // see the clash; the later one (createdAt, then id) withdraws.
    const rivals = await db.appointment.findMany({
      where: { id: { not: appt.id }, status: { in: ACTIVE }, ...(link.ownerId ? { ownerId: link.ownerId } : { bookingLinkId: link.id }) },
      select: { id: true, start: true, durationMins: true, createdAt: true },
    });
    const first = (r: { createdAt: Date; id: string }) => r.createdAt < appt.createdAt || (+r.createdAt === +appt.createdAt && r.id < appt.id);
    if (rivals.some((r) => first(r) && overlaps(r, appt))) {
      await db.appointment.delete({ where: { id: appt.id } });
      throw new BadRequestException("That time is not available. Please choose another.");
    }
    await this.confirmByEmail(db, body.id, appt.id);
    if (f.cycleId && cycleId) await this.log(db, actor!.id, cycleId, `Appointment booked: ${link.name}`);
    return { token: appt.token, cycleId };
  }

  async appointmentPage(bodySlug: string, token: string) {
    const { db } = await this.bySlug(bodySlug);
    const appt = await db.appointment.findUnique({
      where: { token },
      include: { owner: { select: { name: true } }, link: { select: { slug: true, name: true } } },
    });
    // The clock they booked in, falling back to ours if it was booked by hand.
    const zone = safeZone(appt?.timeZone, await this.bodyZone(db));
    return { appt, zone };
  }

  /** The booker's own cancel, from the link in their confirmation email. */
  async cancelByToken(bodySlug: string, token: string, reason?: string) {
    const { body, db } = await this.bySlug(bodySlug);
    const appt = await db.appointment.findUnique({ where: { token } });
    if (!appt) throw new BadRequestException("This booking could not be found.");
    if (appt.status === "CANCELLED") return { cycleId: appt.cycleId };
    if (!ACTIVE.includes(appt.status) || appt.start < new Date())
      throw new BadRequestException("Only an upcoming appointment can be cancelled.");
    await db.appointment.update({
      where: { token },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: cut(reason, 500) || "Cancelled by the client" },
    });
    if (appt.cycleId)
      await db.auditLog.create({
        data: {
          cycleId: appt.cycleId,
          organizationId: appt.organizationId,
          action: "Appointment cancelled by the client",
          detail: `was ${appt.start.toISOString()}`,
        },
      });
    await this.confirmByEmail(db, body.id, appt.id, true);
    return { cycleId: appt.cycleId };
  }

  /**
   * The public new-lead form. A known email records the approach instead of
   * opening a duplicate organisation the sales team would have to merge.
   */
  async enquire(bodySlug: string, f: EnquiryInput) {
    const { db } = await this.bySlug(bodySlug);
    const name = cut(f.name, 160);
    const contactEmail = cut(f.contactEmail, 160);
    if (!name || !contactEmail.includes("@")) throw new BadRequestException("A name and an email address are required.");
    const is = { equals: contactEmail, mode: "insensitive" as const };
    const known = await db.organization.findFirst({ where: { OR: [{ contactEmail: is }, { billingEmail: is }] }, select: { id: true, name: true } });
    if (known) {
      await db.auditLog.create({
        data: { organizationId: known.id, action: "Repeat website enquiry", detail: `${known.name} — ${cut(f.message, 2000)}` },
      });
      return;
    }
    await this.leads.createLead(db, {
      name,
      country: cut(f.country, 80),
      sector: cut(f.sector, 120),
      website: cut(f.website, 200),
      contactName: cut(f.contactName, 120),
      contactEmail,
      contactPhone: cut(f.contactPhone, 40),
      employees: Number(f.employees ?? 1),
      standards: f.standards ?? [],
      scopeStatement: cut(f.message, 2000),
      source: cut(f.src, 80) || "Website enquiry",
      nextAction: "Acknowledge the enquiry",
      nextActionAt: new Date(todayIn(await this.bodyZone(db)).getTime() + DAY_MS),
      via: "via the public enquiry form",
    });
  }

  /** The signed-in client's own appointment, or a refusal. */
  private async own(actor: Actor, id: string) {
    const db = this.prisma.scoped(actor.bodyId);
    const appt = await db.appointment.findUnique({ where: { id }, include: { link: true } });
    if (!appt || !isClient(actor.roles) || !ownsCycle(actor, { organizationId: appt.organizationId ?? "" }))
      throw new ForbiddenException();
    return { db, appt };
  }

  async clientCancel(actor: Actor, id: string, reason = "") {
    const { db, appt } = await this.own(actor, id);
    if (!ACTIVE.includes(appt.status) || appt.start < new Date())
      throw new BadRequestException("Only an upcoming appointment can be cancelled.");
    await db.appointment.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason.trim().slice(0, 500) || `Cancelled by ${actor.name}` },
    });
    if (appt.cycleId) await this.log(db, actor.id, appt.cycleId, `Appointment cancelled by ${actor.name} (client)`);
    await this.confirmByEmail(db, actor.bodyId, id, true);
    return { cycleId: appt.cycleId };
  }

  /** Move a booking to another offered slot, checked exactly as a new booking is. */
  async clientReschedule(actor: Actor, id: string, startIso: string) {
    const { db, appt } = await this.own(actor, id);
    if (!ACTIVE.includes(appt.status) || appt.start < new Date())
      throw new BadRequestException("Only an upcoming appointment can be moved.");
    if (!appt.link || !appt.link.active) throw new BadRequestException("This meeting was arranged by hand. Contact us to move it.");
    const start = new Date(startIso);
    if (Number.isNaN(start.getTime())) throw new BadRequestException("Choose a new time.");
    const zone = safeZone(appt.link.timeZone, await this.bodyZone(db));
    if (!isOffered({ ...appt.link, timeZone: zone }, start, { busy: await this.busyFor(db, appt.link, id) }))
      throw new BadRequestException("That time has just been taken. Please choose another.");
    await db.appointment.update({ where: { id }, data: { start, status: "CONFIRMED" } });
    if (appt.cycleId)
      await this.log(db, actor.id, appt.cycleId, `Appointment moved by ${actor.name} (client) from ${dateTimeIn(zone, appt.start)} to ${dateTimeIn(zone, start)}`);
    await this.confirmByEmail(db, actor.bodyId, id);
    return { cycleId: appt.cycleId };
  }
}
