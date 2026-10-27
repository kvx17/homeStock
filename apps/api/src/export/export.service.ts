import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import type { HouseholdScope } from '../database/types';

@Injectable()
export class ExportService {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  private c() {
    return cols(getDb());
  }

  async exportHousehold(scope: HouseholdScope, actor: AuthUser) {
    const hid = scope.householdId;
    const [
      household,
      rooms,
      containers,
      fieldDefinitions,
      items,
      markets,
      products,
      productOffers,
      priceObservations,
      stockLots,
      stockMovements,
      shoppingItems,
      media,
    ] = await Promise.all([
      this.c().households.findOne({ _id: hid }),
      this.c().rooms.find({ householdId: hid }).toArray(),
      this.c().containers.find({ householdId: hid }).toArray(),
      this.c().fieldDefinitions.find({ householdId: hid }).toArray(),
      this.c().items.find({ householdId: hid }).toArray(),
      this.c().markets.find({ householdId: hid }).toArray(),
      this.c().products.find({ householdId: hid }).toArray(),
      this.c().productOffers.find({ householdId: hid }).toArray(),
      this.c().priceObservations.find({ householdId: hid }).toArray(),
      this.c().stockLots.find({ householdId: hid }).toArray(),
      this.c().stockMovements.find({ householdId: hid }).toArray(),
      this.c().shoppingItems.find({ householdId: hid }).toArray(),
      this.c().media.find({ householdId: hid }).toArray(),
    ]);

    await this.audit.log({
      actorId: actor.id,
      action: 'household.export',
      householdId: hid,
    });

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      household,
      rooms,
      containers,
      fieldDefinitions,
      items,
      markets,
      products,
      productOffers,
      priceObservations,
      stockLots,
      stockMovements,
      shoppingItems,
      media: media.map((m) => ({
        ...m,
        note: 'Binary files must be copied from upload volume separately',
      })),
    };
  }

  async listUsers(actor: AuthUser) {
    if (!actor.isSuperAdmin) return [];
    return this.c()
      .users.find({})
      .project({ passwordHash: 0 })
      .sort({ email: 1 })
      .toArray();
  }

  async listAudit(scope: HouseholdScope | null, actor: AuthUser, limit = 100) {
    if (actor.isSuperAdmin && !scope) {
      return this.audit.list(undefined, limit);
    }
    return this.audit.list(scope!.householdId, limit);
  }
}
