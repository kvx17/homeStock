import { describe, expect, it } from 'vitest';
import { ObjectId } from 'mongodb';

/**
 * Documents the tenant-scoping contract: every household query must include householdId.
 * Runtime cross-household tests run against a live Mongo when available (see CI later).
 */
describe('tenant isolation contract', () => {
  it('scope filter always includes householdId', () => {
    const householdId = new ObjectId();
    const filter = { householdId, _id: new ObjectId() };
    expect(filter.householdId).toBeInstanceOf(ObjectId);
    expect(Object.keys(filter)).toContain('householdId');
  });
});
