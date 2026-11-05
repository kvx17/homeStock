import { Collection, Db } from 'mongodb';
import type {
  ApiTokenDoc,
  AuditEventDoc,
  CatalogProductDoc,
  ContainerDoc,
  FieldDefinitionDoc,
  HouseholdDoc,
  InviteDoc,
  ItemDoc,
  MarketDoc,
  MediaDoc,
  MembershipDoc,
  PriceObservationDoc,
  ProductDoc,
  ProductOfferDoc,
  RoomDoc,
  SessionDoc,
  ShoppingItemDoc,
  StockLotDoc,
  StockMovementDoc,
  TableLayoutDoc,
  UserDoc,
} from './types';

export function cols(db: Db) {
  return {
    users: db.collection<UserDoc>('users'),
    households: db.collection<HouseholdDoc>('households'),
    memberships: db.collection<MembershipDoc>('memberships'),
    sessions: db.collection<SessionDoc>('sessions'),
    apiTokens: db.collection<ApiTokenDoc>('apiTokens'),
    invites: db.collection<InviteDoc>('invites'),
    rooms: db.collection<RoomDoc>('rooms'),
    containers: db.collection<ContainerDoc>('containers'),
    fieldDefinitions: db.collection<FieldDefinitionDoc>('fieldDefinitions'),
    items: db.collection<ItemDoc>('items'),
    media: db.collection<MediaDoc>('media'),
    markets: db.collection<MarketDoc>('markets'),
    catalogProducts: db.collection<CatalogProductDoc>('catalogProducts'),
    products: db.collection<ProductDoc>('products'),
    productOffers: db.collection<ProductOfferDoc>('productOffers'),
    priceObservations: db.collection<PriceObservationDoc>('priceObservations'),
    stockLots: db.collection<StockLotDoc>('stockLots'),
    stockMovements: db.collection<StockMovementDoc>('stockMovements'),
    shoppingItems: db.collection<ShoppingItemDoc>('shoppingItems'),
    auditEvents: db.collection<AuditEventDoc>('auditEvents'),
    tableLayouts: db.collection<TableLayoutDoc>('tableLayouts'),
  };
}

export type Collections = ReturnType<typeof cols>;
export type AnyCollection = Collection;
