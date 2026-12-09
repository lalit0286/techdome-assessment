import type { DbOrTx } from "../db";
import { auditLog } from "../db/schema";

/** Every write records who and when; clinical and money writes also store before/after. */
export async function audit(
  tx: DbOrTx,
  userId: number | null,
  entity: string,
  entityId: number | null,
  action: string,
  before?: unknown,
  after?: unknown,
) {
  await tx.insert(auditLog).values({
    entity,
    entityId,
    action,
    before: (before ?? null) as never,
    after: (after ?? null) as never,
    userId,
  });
}
