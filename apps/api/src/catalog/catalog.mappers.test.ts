import { describe, expect, it } from 'vitest';
import {
  catalogAttribution,
  mapOffV2Response,
  mapUpcItemDbResponse,
} from './catalog.mappers';

describe('mapOffV2Response', () => {
  it('maps a food hit with English name preferred', () => {
    const hit = mapOffV2Response({
      status: 1,
      product: {
        product_name_sk: 'Mlieko',
        product_name: 'Milk',
        product_name_en: 'Milk',
        brands: 'Rajo',
        quantity: '1 l',
        categories_tags: ['en:milks', 'en:dairies'],
        allergens_tags: ['en:milk'],
        nutriments: { 'energy-kcal_100g': 46, fat_100g: 1.5 },
        nutriscore_grade: 'b',
        image_front_url: 'https://images.example/front.jpg',
      },
    });
    expect(hit).toMatchObject({
      name: 'Milk',
      brand: 'Rajo',
      quantityLabel: '1 l',
      categories: ['en:milks', 'en:dairies'],
      allergens: ['en:milk'],
      nutriments: { 'energy-kcal_100g': 46, fat_100g: 1.5 },
      nutriScore: 'b',
      imageUrl: 'https://images.example/front.jpg',
    });
  });

  it('falls back to Slovak when English name is missing', () => {
    const hit = mapOffV2Response({
      status: 1,
      product: {
        product_name_sk: 'Mlieko',
        brands: 'Rajo',
      },
    });
    expect(hit?.name).toBe('Mlieko');
  });

  it('maps beauty/products/pet style payloads (status string, selected_images)', () => {
    const hit = mapOffV2Response({
      status: '1',
      product: {
        product_name: 'Shampoo Sensitive',
        brands: 'Balea',
        quantity: '250 ml',
        categories_tags: ['en:shampoos'],
        allergens_tags: [],
        selected_images: { front: { display: { sk: 'https://img/sk.jpg', en: 'https://img/en.jpg' } } },
      },
    });
    expect(hit?.name).toBe('Shampoo Sensitive');
    expect(hit?.imageUrl).toBe('https://img/en.jpg');
    expect(hit?.categories).toEqual(['en:shampoos']);
  });

  it('returns null on miss status', () => {
    expect(mapOffV2Response({ status: 0, product: {} })).toBeNull();
  });

  it('returns null when product has no name', () => {
    expect(
      mapOffV2Response({
        status: 1,
        product: { brands: 'X', categories_tags: [] },
      }),
    ).toBeNull();
  });

  it('returns null when product is missing', () => {
    expect(mapOffV2Response({ status: 1 })).toBeNull();
  });
});

describe('mapUpcItemDbResponse', () => {
  it('maps a trial lookup hit', () => {
    const hit = mapUpcItemDbResponse({
      code: 'OK',
      total: 1,
      items: [
        {
          title: 'Clorox Bleach 1.89 L',
          brand: 'Clorox',
          size: '1.89 L',
          category: 'Cleaning > Bleach',
          images: ['https://img.example/bleach.jpg', 'https://img.example/2.jpg'],
        },
      ],
    });
    expect(hit).toMatchObject({
      name: 'Clorox Bleach 1.89 L',
      brand: 'Clorox',
      quantityLabel: '1.89 L',
      categories: ['Cleaning', 'Bleach'],
      allergens: [],
      imageUrl: 'https://img.example/bleach.jpg',
    });
  });

  it('returns null when items empty', () => {
    expect(mapUpcItemDbResponse({ code: 'OK', total: 0, items: [] })).toBeNull();
  });

  it('returns null when title missing', () => {
    expect(
      mapUpcItemDbResponse({
        items: [{ brand: 'X', images: [] }],
      }),
    ).toBeNull();
  });
});

describe('catalogAttribution', () => {
  it('names each Open *Facts source and UPCitemdb', () => {
    expect(catalogAttribution('openfoodfacts')).toContain('Open Food Facts');
    expect(catalogAttribution('openproductsfacts')).toContain('Open Products Facts');
    expect(catalogAttribution('openbeautyfacts')).toContain('Open Beauty Facts');
    expect(catalogAttribution('openpetfoodfacts')).toContain('Open Pet Food Facts');
    expect(catalogAttribution('upcitemdb')).toContain('UPCitemdb');
    expect(catalogAttribution('opengtindb')).toContain('Open EAN/GTIN');
  });
});
