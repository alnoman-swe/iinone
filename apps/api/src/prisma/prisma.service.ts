import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { scopeArgs } from "@iinone/core/tenant";
import { PrismaClient } from "../generated/prisma/client.js";

/**
 * `this` is the unscoped client: auth, public token resolvers, webhooks only.
 * Everything behind a session goes through `scoped(bodyId)`, which confines
 * every query to one certification body (see @iinone/core/tenant).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const url = process.env.DATABASE_URL!;
    // node-postgres ignores `?schema=`; Prisma's adapter takes it separately.
    const schema = new URL(url).searchParams.get("schema") ?? undefined;
    super({ adapter: new PrismaPg({ connectionString: url }, { schema }) });
  }

  scoped(bodyId: string) {
    return this.$extends({
      query: {
        $allModels: {
          $allOperations: ({ model, operation, args, query }) =>
            query(scopeArgs(model, operation, args, bodyId) as typeof args),
        },
      },
    });
  }

  onModuleDestroy() {
    return this.$disconnect();
  }
}

export type ScopedPrisma = ReturnType<PrismaService["scoped"]>;
