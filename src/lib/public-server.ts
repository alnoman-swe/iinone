import { notFound } from "next/navigation";

import { rawPrisma } from "./db.ts";

/**
 * The tenant a public URL belongs to. Every public page and action resolves
 * the body from the slug in its path first, then does the rest of its work
 * inside `withBody(body.id, …)`; a slug nobody owns is a 404, not a guess.
 */
export async function bodyBySlug(slug: string) {
  const body = await rawPrisma.certificationBody.findUnique({ where: { slug } });
  if (!body) notFound();
  return body;
}
