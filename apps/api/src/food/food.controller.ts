import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  createMarketSchema,
  createProductSchema,
  priceObserveSchema,
  productQuerySchema,
  renameMarketKindSchema,
  shoppingBoughtSchema,
  shoppingItemCreateSchema,
  shoppingItemUpdateSchema,
  stockAddSchema,
  stockConsumeSchema,
  stockLotUpdateSchema,
  stockOpenSchema,
  updateMarketSchema,
  updateProductSchema,
} from '@homestock/shared';
import { ZodPipe } from '../common/zod.pipe';
import { serialize } from '../common/serialize';
import { toObjectId } from '../common/ids';
import { Auth, RequireScopes } from '../auth/guards';
import type { AuthedRequest } from '../auth/auth.types';
import type { HouseholdScope } from '../database/types';
import { MarketsService } from '../markets/markets.service';
import { ProductsService } from '../products/products.service';
import { StockService } from '../stock/stock.service';
import { ShoppingService } from '../shopping/shopping.service';

function scope(req: AuthedRequest): HouseholdScope {
  return {
    householdId: req.householdId!,
    userId: req.user!.id,
    role: req.user!.isSuperAdmin ? 'superadmin' : req.membership!.role,
  };
}

@Controller()

export class FoodController {
  constructor(
    @Inject(MarketsService) private readonly markets: MarketsService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(StockService) private readonly stock: StockService,
    @Inject(ShoppingService) private readonly shopping: ShoppingService,
  ) {}

  // Markets
  @Get('markets')
  @Auth()
  @RequireScopes('read')
  async listMarkets(@Req() req: AuthedRequest) {
    return serialize(await this.markets.list(scope(req)));
  }

  @Get('markets/kinds')
  @Auth()
  @RequireScopes('read')
  async listMarketKinds(@Req() req: AuthedRequest) {
    return this.markets.listKinds(scope(req));
  }

  @Patch('markets/kinds')
  @Auth('admin')
  async renameMarketKind(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(renameMarketKindSchema)) body: { kind: string; label: string },
  ) {
    return this.markets.renameKind(scope(req), body);
  }

  @Post('markets')
  @Auth('admin')
  async createMarket(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(createMarketSchema)) body: Parameters<MarketsService['create']>[1],
  ) {
    return serialize(await this.markets.create(scope(req), body));
  }

  @Patch('markets/:id')
  @Auth('admin')
  async updateMarket(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(updateMarketSchema)) body: Parameters<MarketsService['update']>[2],
  ) {
    return serialize(await this.markets.update(scope(req), toObjectId(id), body));
  }

  @Delete('markets/:id')
  @Auth('admin')
  async deleteMarket(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.markets.remove(scope(req), toObjectId(id));
  }

  // Products
  @Get('products')
  @Auth()
  @RequireScopes('read')
  async listProducts(@Req() req: AuthedRequest) {
    return serialize(await this.products.list(scope(req)));
  }

  @Get('products/lookup')
  @Auth()
  @RequireScopes('read', 'stock:write')
  async lookup(
    @Req() req: AuthedRequest,
    @Query('barcode') barcode: string,
    @Query('refresh') refresh?: string,
    @Query('q') titleQuery?: string,
  ) {
    return serialize(
      await this.products.lookupBarcode(
        scope(req),
        barcode,
        refresh === '1',
        titleQuery,
      ),
    );
  }

  @Get('products/:id')
  @Auth()
  @RequireScopes('read')
  async getProduct(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.products.get(scope(req), toObjectId(id)));
  }

  @Post('products')
  @Auth()
  @RequireScopes('stock:write')
  async createProduct(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(createProductSchema)) body: Parameters<ProductsService['create']>[1],
  ) {
    return serialize(await this.products.create(scope(req), body));
  }

  @Post('products/:id/query')
  @Auth()
  @RequireScopes('stock:write')
  async queryProduct(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(productQuerySchema)) body: { query?: string },
  ) {
    return serialize(
      await this.products.queryCatalog(scope(req), toObjectId(id), body),
    );
  }

  @Patch('products/:id')
  @Auth()
  @RequireScopes('stock:write')
  async updateProduct(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(updateProductSchema)) body: Parameters<ProductsService['update']>[2],
  ) {
    return serialize(await this.products.update(scope(req), toObjectId(id), body));
  }

  @Get('products/:id/prices')
  @Auth()
  @RequireScopes('read')
  async prices(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.products.priceHistory(scope(req), toObjectId(id)));
  }

  @Get('products/:id/movements')
  @Auth()
  @RequireScopes('read')
  async productMovements(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Query('limit') limit?: string,
  ) {
    return serialize(
      await this.stock.listMovements(
        scope(req),
        toObjectId(id),
        limit ? Number(limit) : 8,
      ),
    );
  }

  @Post('prices')
  @Auth()
  @RequireScopes('stock:write')
  async observePrice(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(priceObserveSchema)) body: Parameters<ProductsService['observePrice']>[1],
  ) {
    return this.products.observePrice(scope(req), body);
  }

  // Stock
  @Post('stock/add')
  @Auth()
  @RequireScopes('stock:write')
  async stockAdd(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(stockAddSchema)) body: Parameters<StockService['add']>[1],
  ) {
    return serialize(await this.stock.add(scope(req), body));
  }

  @Post('stock/lots/:id/consume')
  @Auth()
  @RequireScopes('stock:write')
  async consume(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(stockConsumeSchema)) body: Parameters<StockService['consume']>[2],
  ) {
    return serialize(await this.stock.consume(scope(req), toObjectId(id), body));
  }

  @Post('stock/lots/:id/open')
  @Auth()
  @RequireScopes('stock:write')
  async open(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(stockOpenSchema)) body: { openedOn?: string },
  ) {
    return serialize(await this.stock.open(scope(req), toObjectId(id), body.openedOn));
  }

  @Patch('stock/lots/:id')
  @Auth()
  @RequireScopes('stock:write')
  async updateLot(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(stockLotUpdateSchema))
    body: { expiresOn?: string | null; containerId?: string | null },
  ) {
    return serialize(await this.stock.updateLot(scope(req), toObjectId(id), body));
  }

  @Get('stock/lots')
  @Auth()
  @RequireScopes('read')
  async lots(
    @Req() req: AuthedRequest,
    @Query('productId') productId?: string,
    @Query('containerId') containerId?: string,
  ) {
    return serialize(
      await this.stock.listLots(scope(req), {
        productId: productId ? toObjectId(productId) : undefined,
        containerId: containerId ? toObjectId(containerId) : undefined,
      }),
    );
  }

  @Get('inbox')
  @Auth()
  @RequireScopes('read')
  async inbox(@Req() req: AuthedRequest, @Query('days') days?: string) {
    return serialize(await this.stock.inbox(scope(req), days ? Number(days) : 7));
  }

  // Shopping
  @Get('shopping')
  @Auth()
  @RequireScopes('read')
  async shoppingList(@Req() req: AuthedRequest) {
    return serialize(await this.shopping.list(scope(req)));
  }

  @Post('shopping')
  @Auth()
  @RequireScopes('shopping:write')
  async shoppingCreate(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(shoppingItemCreateSchema))
    body: Parameters<ShoppingService['create']>[1],
  ) {
    return serialize(await this.shopping.create(scope(req), body));
  }

  @Patch('shopping/:id')
  @Auth()
  @RequireScopes('shopping:write')
  async shoppingUpdate(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(shoppingItemUpdateSchema))
    body: { quantity?: number; marketId?: string | null; label?: string },
  ) {
    return serialize(await this.shopping.update(scope(req), toObjectId(id), body));
  }

  @Post('shopping/:id/check')
  @Auth()
  @RequireScopes('shopping:write')
  async shoppingCheck(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.shopping.toggleCheck(scope(req), toObjectId(id), true));
  }

  @Post('shopping/:id/uncheck')
  @Auth()
  @RequireScopes('shopping:write')
  async shoppingUncheck(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.shopping.toggleCheck(scope(req), toObjectId(id), false));
  }

  @Post('shopping/:id/bought')
  @Auth()
  @RequireScopes('shopping:write')
  async shoppingBought(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(shoppingBoughtSchema)) body: Parameters<ShoppingService['markBought']>[2],
  ) {
    return serialize(await this.shopping.markBought(scope(req), toObjectId(id), body));
  }

  @Delete('shopping/:id')
  @Auth()
  @RequireScopes('shopping:write')
  async shoppingDelete(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.shopping.remove(scope(req), toObjectId(id));
  }

  @Post('shopping/add-shortages')
  @Auth()
  @RequireScopes('shopping:write')
  async addShortages(@Req() req: AuthedRequest) {
    return serialize(await this.shopping.addShortages(scope(req)));
  }
}
