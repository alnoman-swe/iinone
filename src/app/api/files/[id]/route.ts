import { prisma } from "@/lib/db";
import { sessionActor } from "@/lib/session";
import { isStaff, ownsCycle } from "@/lib/portal";

/**
 * One uploaded file, for staff of the body or the client who owns the cycle.
 * Always served as an attachment with sniffing off: a client's upload is never
 * rendered inside our origin, whatever it claims to be.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/files/[id]">) {
  const actor = await sessionActor();
  if (!actor) return new Response("Sign in first", { status: 401 });

  const { id } = await ctx.params;
  // Tenant-scoped through the session, so another body's file is simply not found.
  const file = await prisma.clientFile.findUnique({
    where: { id },
    include: { cycle: { select: { organizationId: true } } },
  });
  if (!file) return new Response("Not found", { status: 404 });
  if (!isStaff(actor.roles) && !ownsCycle(actor, file.cycle)) return new Response("Not permitted", { status: 403 });

  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
