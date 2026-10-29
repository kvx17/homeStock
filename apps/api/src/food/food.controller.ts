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
  shoppingBoughtSchema,
  shoppingItemCreateSchema,
  stockAddSchema,
  stockConsumeSchema,
  stockOpenSchema,
  updateMarketSchema,
  updateProductSchema,
} from '@homestock/shared';
import { ZodPipe } from '../common/zod.pipe';
import { serialize } from '../common/serialize';
import { toObjectId } from '../common/ids';
import { Auth } from '../auth/guards';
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
  async listMarkets(@Req() req: AuthedRequest) {
    return serialize(await this.markets.list(scope(req)));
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
  async listProducts(@Req() req: AuthedRequest) {
    return serialize(await this.products.list(scope(req)));
  }

  @Get('products/lookup')
  @Auth()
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
  async getProduct(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.products.get(scope(req), toObjectId(id)));
  }

  @Post('products')
  @Auth()
  async createProduct(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(createProductSchema)) body: Parameters<ProductsService['create']>[1],
  ) {
    return serialize(await this.products.create(scope(req), body));
  }

  @Post('products/:id/query')
  @Auth()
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
  async updateProduct(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(updateProductSchema)) body: Parameters<ProductsService['update']>[2],
  ) {
    return serialize(await this.products.update(scope(req), toObjectId(id), body));
  }

  @Get('products/:id/prices')
  @Auth()
  async prices(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.products.priceHistory(scope(req), toObjectId(id)));
  }

  @Post('prices')
  @Auth()
  async observePrice(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(priceObserveSchema)) body: Parameters<ProductsService['observePrice']>[1],
  ) {
    return this.products.observePrice(scope(req), body);
  }

  // Stock
  @Post('stock/add')
  @Auth()
  async stockAdd(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(stockAddSchema)) body: Parameters<StockService['add']>[1],
  ) {
    return serialize(await this.stock.add(scope(req), body));
  }

  @Post('stock/lots/:id/consume')
  @Auth()
  async consume(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(stockConsumeSchema)) body: Parameters<StockService['consume']>[2],
  ) {
    return serialize(await this.stock.consume(scope(req), toObjectId(id), body));
  }

  @Post('stock/lots/:id/open')
  @Auth()
  async open(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(stockOpenSchema)) body: { openedOn?: string },
  ) {
    return serialize(await this.stock.open(scope(req), toObjectId(id), body.openedOn));
  }

  @Get('stock/lots')
  @Auth()
  async lots(@Req() req: AuthedRequest, @Query('productId') productId?: string) {
    return serialize(
      await this.stock.listLots(
        scope(req),
        productId ? toObjectId(productId) : undefined,
      ),
    );
  }

  @Get('inbox')
  @Auth()
  async inbox(@Req() req: AuthedRequest, @Query('days') days?: string) {
    return serialize(await this.stock.inbox(scope(req), days ? Number(days) : 7));
  }

  // Shopping
  @Get('shopping')
  @Auth()
  async shoppingList(@Req() req: AuthedRequest) {
    return serialize(await this.shopping.list(scope(req)));
  }

  @Post('shopping')
  @Auth()
  async shoppingCreate(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(shoppingItemCreateSchema))
    body: Parameters<ShoppingService['create']>[1],
  ) {
    return serialize(await this.shopping.create(scope(req), body));
  }

  @Post('shopping/:id/check')
  @Auth()
  async shoppingCheck(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.shopping.toggleCheck(scope(req), toObjectId(id), true));
  }

  @Post('shopping/:id/uncheck')
  @Auth()
  async shoppingUncheck(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.shopping.toggleCheck(scope(req), toObjectId(id), false));
  }

  @Post('shopping/:id/bought')
  @Auth()
  async shoppingBought(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(shoppingBoughtSchema)) body: Parameters<ShoppingService['markBought']>[2],
  ) {
    return serialize(await this.shopping.markBought(scope(req), toObjectId(id), body));
  }

  @Delete('shopping/:id')
  @Auth()
  async shoppingDelete(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.shopping.remove(scope(req), toObjectId(id));
  }

  @Post('shopping/add-shortages')
  @Auth()
  async addShortages(@Req() req: AuthedRequest) {
    return serialize(await this.shopping.addShortages(scope(req)));
  }
}
