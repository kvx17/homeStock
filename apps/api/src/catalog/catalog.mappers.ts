/** Shared mapping from remote catalog APIs into CatalogService fetch shape. */

export type CatalogFetch = {
  name: string;
  brand?: string;
  quantityLabel?: string;
  description?: string;
  ingredientsText?: string;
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

  // Prefer English; fall back to default then Slovak when English is missing.
  const name =
    (product.product_name_en as string) ||
    (product.product_name as string) ||
    (product.product_name_sk as string);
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
    selected?.front?.display?.en ||
    selected?.front?.display?.sk ||
    (typeof product.image_front_url === 'string' ? product.image_front_url : undefined) ||
    (typeof product.image_url === 'string' ? product.image_url : undefined) ||
    undefined;

  const generic =
    typeof product.generic_name_en === 'string'
      ? product.generic_name_en
      : typeof product.generic_name === 'string'
        ? product.generic_name
        : typeof product.generic_name_sk === 'string'
          ? product.generic_name_sk
          : undefined;
  const ingredients =
    typeof product.ingredients_text_en === 'string'
      ? product.ingredients_text_en
      : typeof product.ingredients_text === 'string'
        ? product.ingredients_text
        : typeof product.ingredients_text_sk === 'string'
          ? product.ingredients_text_sk
          : undefined;

  return {
    name: name.trim(),
    brand: (product.brands as string) || undefined,
    quantityLabel: (product.quantity as string) || undefined,
    description: generic?.trim() || undefined,
    ingredientsText: ingredients?.trim() || undefined,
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
  description?: string;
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
    description: item.description?.trim() || undefined,
    categories,
    allergens: [],
    imageUrl,
  };
}

/** Parse OpenGTINDB text response (name=… / detailname=… / vendor=…). */
export function mapOpenGtinDbText(body: string): CatalogFetch | null {
  if (!body || /error\s*=\s*1/i.test(body) || /not\s*found/i.test(body)) return null;
  const get = (key: string) => {
    const m = body.match(new RegExp(`(?:^|\\n)${key}\\s*=\\s*(.+?)(?:\\r?\\n|$)`, 'i'));
    return m?.[1]?.trim() || undefined;
  };
  const name = get('detailname') || get('name');
  if (!name) return null;
  const vendor = get('vendor');
  const category = get('maincat') || get('category');
  const description = get('descr') || get('description');
  return {
    name,
    brand: vendor,
    description,
    categories: category ? [category] : [],
    allergens: [],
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
    case 'opengtindb':
      return 'Data from Open EAN/GTIN Database';
    default:
      return `Data from ${source}`;
  }
}

/** Merge remote hits: keep first name/brand/image; union tags; fill missing scalars. */
export function mergeCatalogFetches(
  hits: Array<{ source: string; fetch: CatalogFetch }>,
): { merged: CatalogFetch; sources: string[]; attribution: string } | null {
  if (!hits.length) return null;
  const sources: string[] = [];
  const categories = new Set<string>();
  const allergens = new Set<string>();
  const nutriments: Record<string, number> = {};
  let name = '';
  let brand: string | undefined;
  let quantityLabel: string | undefined;
  let description: string | undefined;
  let ingredientsText: string | undefined;
  let nutriScore: string | undefined;
  let imageUrl: string | undefined;

  for (const { source, fetch: f } of hits) {
    sources.push(source);
    if (!name && f.name) name = f.name;
    if (!brand && f.brand) brand = f.brand;
    if (!quantityLabel && f.quantityLabel) quantityLabel = f.quantityLabel;
    if (!description && f.description) description = f.description;
    else if (f.description && description && f.description.length > description.length) {
      description = f.description;
    }
    if (!ingredientsText && f.ingredientsText) ingredientsText = f.ingredientsText;
    if (!nutriScore && f.nutriScore) nutriScore = f.nutriScore;
    if (!imageUrl && f.imageUrl) imageUrl = f.imageUrl;
    for (const c of f.categories ?? []) categories.add(c);
    for (const a of f.allergens ?? []) allergens.add(a);
    if (f.nutriments) {
      for (const [k, v] of Object.entries(f.nutriments)) {
        if (nutriments[k] == null && typeof v === 'number') nutriments[k] = v;
      }
    }
  }
  if (!name) return null;
  return {
    merged: {
      name,
      brand,
      quantityLabel,
      description,
      ingredientsText,
      categories: [...categories].slice(0, 40),
      allergens: [...allergens].slice(0, 40),
      nutriments: Object.keys(nutriments).length ? nutriments : undefined,
      nutriScore,
      imageUrl,
    },
    sources: [...new Set(sources)],
    attribution: sources.map(catalogAttribution).join(' · '),
  };
}

/** Fill only empty fields on `base` from `incoming` (does not overwrite). */
export function fillMissingCatalogFetch(
  base: CatalogFetch,
  incoming: CatalogFetch,
): CatalogFetch {
  const categories = new Set([...(base.categories ?? []), ...(incoming.categories ?? [])]);
  const allergens = new Set([...(base.allergens ?? []), ...(incoming.allergens ?? [])]);
  const nutriments = { ...(base.nutriments ?? {}) };
  if (incoming.nutriments) {
    for (const [k, v] of Object.entries(incoming.nutriments)) {
      if (nutriments[k] == null) nutriments[k] = v;
    }
  }
  return {
    name: base.name || incoming.name,
    brand: base.brand || incoming.brand,
    quantityLabel: base.quantityLabel || incoming.quantityLabel,
    description: base.description || incoming.description,
    ingredientsText: base.ingredientsText || incoming.ingredientsText,
    categories: [...categories].slice(0, 40),
    allergens: [...allergens].slice(0, 40),
    nutriments: Object.keys(nutriments).length ? nutriments : undefined,
    nutriScore: base.nutriScore || incoming.nutriScore,
    imageUrl: base.imageUrl || incoming.imageUrl,
  };
}
