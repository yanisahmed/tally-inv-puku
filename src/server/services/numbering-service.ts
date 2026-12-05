import 'server-only';

import type { ClientSession } from 'mongoose';

import { DocumentCounterModel } from '@/server/db/models/document-counter.model';

/**
 * Increment and return the next document sequence for a scope.
 *
 * The counter lives in MongoDB so the increment is atomic and safe under
 * concurrent requests, which the plan requires for human-readable numbers.
 */
export async function nextDocumentSequence(
  businessId: string,
  scope: string,
  year: number,
  session?: ClientSession,
): Promise<number> {
  const counter = await DocumentCounterModel.findOneAndUpdate(
    { businessId, scope, year },
    { $inc: { sequence: 1 } },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
      ...(session ? { session } : {}),
    },
  )
    .lean<{ sequence: number } | null>()
    .exec();

  return counter?.sequence ?? 1;
}
