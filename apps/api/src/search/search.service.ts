import { Inject, Injectable } from '@nestjs/common';
import { buildSearchText, foldDiacritics, looksLikeBarcode, normalizeBarcode } from '@homestock/shared';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import type { HouseholdScope } from '../database/types';
import { CatalogService } from '../catalog/catalog.service';
import { ProductsService } from '../products/products.service';

@Injectable()
export class SearchService {
  constructor(
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  private c() {
    return cols(getDb());
  }

  async search(scope: HouseholdScope, q: string) {
    if (looksLikeBarcode(q)) {
      const barcode = normalizeBarcode(q);
      if (barcode) {
        const lookup = await this.products.lookupBarcode(scope, barcode);
        return {
          query: q,
          barcode: lookup,
          food: lookup.product ? [lookup.product] : [],
          catalog: lookup.catalog
            ? [
                {
                  barcode: lookup.catalog.barcode,
                  name: lookup.catalog.name,
                  brand: lookup.catalog.brand,
                  quantityLabel: lookup.catalog.quantityLabel,
                  nutriScore: lookup.catalog.nutriScore,
                  source: lookup.catalog.source,
                  attribution: lookup.catalog.attribution,
                },
              ]
            : [],
          items: [],
          places: [],
          shopping: [],
        };
      }
    }

    const needle = foldDiacritics(q);
    const prefix = new RegExp('^' + escapeRegex(needle));
    const contains = new RegExp(escapeRegex(needle));
    const hid = scope.householdId;

    const [food, items, containers, rooms, shopping, catalog] = await Promise.all([
      this.c()
        .products.find({ householdId: hid, searchText: contains })
        .limit(20)
        .toArray(),
      this.c()
        .items.find({ householdId: hid, searchText: contains })
        .limit(20)
        .toArray(),
      this.c()
        .containers.find({ householdId: hid, searchText: contains })
        .limit(20)
        .toArray(),
      this.c()
        .rooms.find({ householdId: hid, searchText: contains })
        .limit(10)
        .toArray(),
      this.c()
        .shoppingItems.find({
          householdId: hid,
          $or: [{ label: { $regex: contains, $options: 'i' } }],
        })
        .limit(10)
        .toArray(),
      this.catalog.searchFood(q, 12),
    ]);

    // Enrich places with breadcrumbs
    const places = [];
    for (const room of rooms) {
      places.push({ type: 'room', id: room._id, name: room.name, breadcrumb: room.name });
    }
    for (const c of containers) {
      const ancestors = c.ancestorIds.length
        ? await this.c()
            .containers.find({ _id: { $in: c.ancestorIds }, householdId: hid })
            .toArray()
        : [];
      const byId = new Map(ancestors.map((a) => [a._id.toHexString(), a]));
      const names = c.ancestorIds
        .map((id) => byId.get(id.toHexString())?.name)
        .filter(Boolean);
      let roomName = '';
      if (c.roomId) {
        const room = await this.c().rooms.findOne({ _id: c.roomId });
        roomName = room?.name ?? '';
      } else if (c.ancestorIds[0]) {
        const top = byId.get(c.ancestorIds[0].toHexString());
        if (top?.roomId) {
          const room = await this.c().rooms.findOne({ _id: top.roomId });
          roomName = room?.name ?? '';
        }
      }
      const breadcrumb = [roomName, ...names, c.name].filter(Boolean).join(' / ');
      places.push({
        type: 'container',
        id: c._id,
        name: c.name,
        breadcrumb,
      });
    }

    // Prefer prefix matches first
    food.sort((a, b) => score(a.searchText, prefix) - score(b.searchText, prefix));
    items.sort((a, b) => score(a.searchText, prefix) - score(b.searchText, prefix));

    // Drop OFF hits already present as household products (same barcode)
    const ownedBarcodes = new Set(
      food.map((p) => p.barcode).filter((b): b is string => typeof b === 'string'),
    );
    const catalogFresh = catalog.filter((h) => !ownedBarcodes.has(h.barcode));

    return {
      query: q,
      folded: needle,
      food,
      catalog: catalogFresh,
      items,
      places,
      shopping,
      _meta: { buildSearchTextExample: buildSearchText(q) },
    };
  }
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function score(text: string, prefix: RegExp) {
  return prefix.test(text) ? 0 : 1;
}
