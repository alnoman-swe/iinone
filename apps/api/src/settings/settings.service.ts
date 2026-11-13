import { BadRequestException, Injectable } from "@nestjs/common";
import { stepsFrom } from "@iinone/core/dunning";
import { issuerOf } from "@iinone/core/issuer";
import { resolveTables } from "@iinone/core/manday/resolve";
import { declarationBlocks } from "@iinone/core/settings-access";
import type { ScopedPrisma, ScopedTx } from "../prisma/prisma.service.js";

/** Reads of the body's own configuration that the workflow, invoicing and documents share. */
@Injectable()
export class SettingsService {
  /** The signed-in tenant's own row; the scoped client supplies the id. */
  body(db: ScopedTx) {
    return db.certificationBody.findFirstOrThrow();
  }

  /** The issuer block every outward document prints. */
  async issuer(db: ScopedPrisma) {
    return issuerOf(await this.body(db));
  }

  /** Baseline duration tables merged with whatever this body has configured. */
  async tables(db: ScopedPrisma) {
    return resolveTables(await db.schemeTableConfig.findMany());
  }

  /** Everything the invoicing side needs from configuration, in one read. */
  async billing(db: ScopedTx) {
    const b = await this.body(db);
    return {
      currency: b.baseCurrency,
      prefix: b.invoicePrefix,
      paymentTermsDays: b.paymentTermsDays,
      remitTo: b.remitTo,
      steps: stepsFrom(b.dunningOffsets),
    };
  }

  /**
   * ISO 17021-1 §5.2.2 — refuse to put someone near a client they have declared
   * a relationship with. Called at assignment and at review: the one place both
   * paths route through, so a new caller cannot forget it.
   */
  async assertNoConflict(db: ScopedPrisma, userId: string, cycleId: string) {
    const [cycle, declarations] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({
        where: { id: cycleId },
        select: { organizationId: true, organization: { select: { name: true } } },
      }),
      db.impartialityDeclaration.findMany({ where: { userId } }),
    ]);
    if (declarations.some((d) => declarationBlocks([d], cycle.organizationId)))
      throw new BadRequestException(
        `Impartiality: a relationship with ${cycle.organization.name} has been declared for this person and the cooling-off period has not lapsed (ISO 17021-1 §5.2.2).`,
      );
  }
}
