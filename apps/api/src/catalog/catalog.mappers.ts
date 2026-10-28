/** Shared mapping from remote catalog APIs into CatalogService fetch shape. */

export type CatalogFetch = {
  name: string;
  brand?: string;
  quantityLabel?: string;
  categories: string[];
  allergens: string[];
  nutriments?: Record<string, number>;
  nutriScore?: string;
  imageUrl?: string;
};

const NUTRIMENT_KEYS = [
  'energy-kcal_100g',
  'fat_100g',
  'saturated-fat_100g',
  'carbohydrates_100g',
  'sugars_100g',
  'proteins_100g',
  'salt_100g',
] as const;

/** Open *Facts API v2 product payload → CatalogFetch, or null if not found / no name. */
export function mapOffV2Response(data: {
  status?: string | number;
  product?: Record<string, unknown>;
}): CatalogFetch | null {
  const statusOk = data.status === 1 || data.status === '1';
  const product = data.product;
  if (!statusOk || !product) return null;

  const name =
    (product.product_name_sk as string) ||
    (product.product_name as string) ||
    (product.product_name_en as string);
  if (!name?.trim()) return null;

  const nutrimentsRaw = (product.nutriments ?? {}) as Record<string, number>;
  const nutriments: Record<string, number> = {};
  for (const key of NUTRIMENT_KEYS) {
    if (typeof nutrimentsRaw[key] === 'number') nutriments[key] = nutrimentsRaw[key]!;
  }

  const selected = product.selected_images as
    | { front?: { display?: { sk?: string; en?: string } } }
    | undefined;
  const imageUrl =
    selected?.front?.display?.sk ||
    selected?.front?.display?.en ||
    (typeof product.image_front_url === 'string' ? product.image_front_url : undefined) ||
    (typeof product.image_url === 'string' ? product.image_url : undefined) ||
    undefined;

  return {
    name: name.trim(),
    brand: (product.brands as string) || undefined,
    quantityLabel: (product.quantity as string) || undefined,
    categories: ((product.categories_tags as string[]) ?? []).slice(0, 20),
    allergens: ((product.allergens_tags as string[]) ?? []).slice(0, 20),
    nutriments: Object.keys(nutriments).length ? nutriments : undefined,
    nutriScore: (product.nutriscore_grade as string) || undefined,
    imageUrl,
  };
}

type UpcItem = {
  title?: string;
  brand?: string;
  size?: string;
  category?: string;
  images?: string[];
};

/** UPCitemdb trial lookup payload → CatalogFetch, or null if empty. */
export function mapUpcItemDbResponse(data: {
  code?: string;
  total?: number;
  items?: UpcItem[];
}): CatalogFetch | null {
  const item = data.items?.[0];
  if (!item) return null;
  const name = item.title?.trim();
  if (!name) return null;

  const categories =
    typeof item.category === 'string' && item.category.trim()
      ? item.category
          .split(/[/>]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 20)
      : [];

  const imageUrl =
    Array.isArray(item.images) && typeof item.images[0] === 'string'
      ? item.images[0]
      : undefined;

  return {
    name,
    brand: item.brand?.trim() || undefined,
    quantityLabel: item.size?.trim() || undefined,
    categories,
    allergens: [],
    imageUrl,
  };
}

export function catalogAttribution(source: string): string {
  switch (source) {
    case 'openfoodfacts':
      return 'Data from Open Food Facts';
    case 'openproductsfacts':
      return 'Data from Open Products Facts';
    case 'openbeautyfacts':
      return 'Data from Open Beauty Facts';
    case 'openpetfoodfacts':
      return 'Data from Open Pet Food Facts';
    case 'upcitemdb':
      return 'Data from UPCitemdb';
    default:
      return `Data from ${source}`;
  }
}
