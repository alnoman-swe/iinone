import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import { scopeArgs } from "@iinone/core/tenant";

const url = process.env.DATABASE_URL!;
// node-postgres ignores `?schema=`; Prisma's adapter takes it separately.
const schema = new URL(url).searchParams.get("schema") ?? undefined;

const g = globalThis as unknown as { prisma?: PrismaClient };

/** Unscoped. Only for auth, public token resolvers, webhooks, the seed and tests. */
export const rawPrisma =
  g.prisma ?? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }, { schema }) });
if (process.env.NODE_ENV !== "production") g.prisma = rawPrisma;

/**
 * Tenant resolution, in order: an explicit `withBody()` scope (public routes
 * that found the body from a slug or token), else the session cookie. Nothing
 * else — a missing tenant throws rather than widening the query.
 */
const scope = new AsyncLocalStorage<string>();
// Awaited inside the scope on purpose: a PrismaPromise runs its query (and the
// extension hook) only when awaited, so returning it would run it outside.
export const withBody = <T>(bodyId: string, fn: () => Promise<T>) =>
  scope.run(bodyId, async () => await fn());

/**
 * Imported lazily so this file never pulls in next/headers at load: the seed
 * and the tests import it under plain Node, where that module does not exist.
 */
const fromSession = () =>
  import("./session.ts")
    .then((m) => m.sessionActor())
    .then((a) => a?.bodyId ?? null)
    .catch(() => null);

export async function currentBodyId(): Promise<string> {
  const id = scope.getStore() ?? (await fromSession());
  if (!id) throw new Error("No tenant: not signed in and not inside withBody().");
  return id;
}

/**
 * Every query through this client is confined to the current tenant, so the
 * call sites across the app do not know tenancy exists.
 *
 * ponytail: an unchecked FK id posted from a form (ownerId, a team member's
 * userId) is not validated across tenants here; every such action reads the
 * row through this client first, which is where a foreign id fails.
 */
export const prisma = rawPrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const bodyId = await currentBodyId();
        return query(scopeArgs(model, operation, args, bodyId) as typeof args);
      },
    },
  },
});
