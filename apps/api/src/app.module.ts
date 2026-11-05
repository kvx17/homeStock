import { Module } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { AuditService } from './audit/audit.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { TokensService } from './auth/tokens.service';
import { AuthGuard, CsrfGuard, HouseholdGuard, RolesGuard, ScopesGuard } from './auth/guards';
import { AdminController } from './admin/admin.controller';
import { CatalogService } from './catalog/catalog.service';
import { ExportService } from './export/export.service';
import { FoodController } from './food/food.controller';
import { HealthController } from './health.controller';
import { HouseholdsController } from './households/households.controller';
import { HouseholdsService } from './households/households.service';
import { ItemsController } from './items/items.controller';
import { ItemsService } from './items/items.service';
import { LocationsController } from './locations/locations.controller';
import { LocationsService } from './locations/locations.service';
import { MarketsService } from './markets/markets.service';
import { MediaController } from './media/media.controller';
import { MediaService } from './media/media.service';
import { ProductsService } from './products/products.service';
import { SearchController } from './search/search.controller';
import { SearchService } from './search/search.service';
import { ShoppingService } from './shopping/shopping.service';
import { StockService } from './stock/stock.service';

@Module({
  controllers: [
    HealthController,
    AuthController,
    HouseholdsController,
    LocationsController,
    ItemsController,
    MediaController,
    FoodController,
    SearchController,
    AdminController,
  ],
  providers: [
    AuditService,
    AuthService,
    TokensService,
    HouseholdsService,
    LocationsService,
    ItemsService,
    MediaService,
    CatalogService,
    MarketsService,
    ProductsService,
    StockService,
    ShoppingService,
    SearchService,
    ExportService,
    HouseholdGuard,
    RolesGuard,
    ScopesGuard,
    {
      provide: APP_GUARD,
      useFactory: (auth: AuthService, tokens: TokensService, reflector: Reflector) =>
        new AuthGuard(auth, tokens, reflector),
      inject: [AuthService, TokensService, Reflector],
    },
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule {}
