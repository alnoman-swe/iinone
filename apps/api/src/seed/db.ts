import { AsyncLocalStorage } from "node:async_hooks";
import { BOOTSTRAP_STAGES, BOOTSTRAP_TEMPLATES } from "@iinone/core/bootstrap";
import { scopeArgs } from "@iinone/core/tenant";
import { PrismaService } from "../prisma/prisma.service.js";

/**
 * The seed's database: the same tenant predicate the API applies, carried in
 * AsyncLocalStorage so a long demo script reads as plain Prisma inside
 * `withBody(id, …)`. A query with no tenant throws rather than widening.
 */
export const rawPrisma = new PrismaService();

const scope = new AsyncLocalStorage<string>();

// Awaited inside the scope on purpose: a PrismaPromise runs its query (and the
// extension hook) only when awaited, so returning it would run it outside.
export const withBody = <T>(bodyId: string, fn: () => Promise<T>) => scope.run(bodyId, async () => await fn());

export const prisma = rawPrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const bodyId = scope.getStore();
        if (!bodyId) throw new Error("No tenant: not inside withBody().");
        return query(scopeArgs(model, operation, args, bodyId) as typeof args);
      },
    },
  },
});

/** What signup gives a new body, for the demo bodies too. */
export const bootstrapBody = (bodyId: string) =>
  withBody(bodyId, async () => {
    await prisma.pipelineStage.createMany({ data: BOOTSTRAP_STAGES });
    for (const data of BOOTSTRAP_TEMPLATES) await prisma.formTemplate.create({ data });
  });
