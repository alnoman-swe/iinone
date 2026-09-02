import { cache } from "react";

import { prisma } from "./db.ts";
import { currentActor } from "./session.ts";
import { DEFAULT_ZONE, safeZone } from "./timezone.ts";

/**
 * Which clock a given screen is read in.
 *
 * Three zones exist in this product and they answer three different questions:
 *
 * - the **body's** zone is where the office is, and is what office hours mean;
 * - a **person's** zone is where that member of staff actually is, and is what
 *   their diary should read in — blank inherits the body's;
 * - a **booker's** zone is whatever their browser said when they picked a time,
 *   stored on the appointment so their confirmation speaks their clock.
 *
 * Memoised per request: the diary asks for the display zone once per row
 * otherwise, and the body row would be re-read every time.
 */

export const bodyZone = cache(async (): Promise<string> => {
  const body = await prisma.certificationBody.findUnique({
    where: { id: "cb" },
    select: { timeZone: true },
  });
  return safeZone(body?.timeZone, DEFAULT_ZONE);
});

/** The signed-in person's clock, falling back to the body's. */
export const displayZone = cache(async (): Promise<string> => {
  const [actor, fallback] = await Promise.all([currentActor(), bodyZone()]);
  return safeZone(actor.timeZone, fallback);
});

/** The zone a booking link's office hours are written in. */
export const linkZone = async (link: { timeZone: string }) =>
  safeZone(link.timeZone, await bodyZone());
