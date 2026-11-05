type AnyRec = Record<string, unknown>;

function idOf(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && 'id' in (v as AnyRec)) return String((v as AnyRec).id);
  return undefined;
}

export function compactShopping(items: unknown[], markets: unknown[] = []) {
  const marketNames = new Map<string, string>();
  for (const m of markets) {
    const r = m as AnyRec;
    const id = idOf(r.id ?? r._id);
    if (id && typeof r.name === 'string') marketNames.set(id, r.name);
  }
  return (items as AnyRec[]).map((it) => {
    const marketId = idOf(it.marketId);
    return {
      id: idOf(it.id ?? it._id),
      label: it.label ?? it.name,
      quantity: it.quantity,
      unit: it.unit,
      checked: it.checked ?? false,
      productId: idOf(it.productId),
      marketId,
      market: marketId ? marketNames.get(marketId) : undefined,
    };
  });
}

export function compactAlerts(inbox: AnyRec) {
  return {
    expiring: Array.isArray(inbox.expiring)
      ? (inbox.expiring as AnyRec[]).map((x) => ({
          lotId: idOf(x.id ?? x._id ?? x.lotId),
          productId: idOf(x.productId),
          name: x.name ?? x.productName,
          quantity: x.quantity,
          unit: x.unit,
          expiresOn: x.expiresOn,
          place: x.place ?? x.breadcrumb ?? x.containerName,
        }))
      : [],
    lowStock: Array.isArray(inbox.lowStock)
      ? (inbox.lowStock as AnyRec[]).map((x) => ({
          productId: idOf(x.id ?? x._id ?? x.productId),
          name: x.name,
          quantity: x.quantity ?? x.totalQuantity,
          minQuantity: x.minQuantity,
          unit: x.unit,
        }))
      : [],
  };
}

export function compactFind(result: AnyRec) {
  const food = Array.isArray(result.food)
    ? (result.food as AnyRec[]).slice(0, 12).map((p) => ({
        id: idOf(p.id ?? p._id),
        name: p.name,
        brand: p.brand,
        barcode: p.barcode,
        unit: p.unit,
        minQuantity: p.minQuantity,
      }))
    : [];
  const places = Array.isArray(result.places)
    ? (result.places as AnyRec[]).slice(0, 12).map((p) => ({
        type: p.type,
        id: idOf(p.id ?? p._id),
        name: p.name,
        breadcrumb: p.breadcrumb,
      }))
    : [];
  const items = Array.isArray(result.items)
    ? (result.items as AnyRec[]).slice(0, 12).map((i) => ({
        id: idOf(i.id ?? i._id),
        name: i.name,
        tags: i.tags,
        containerId: idOf(i.containerId),
      }))
    : [];
  const shopping = Array.isArray(result.shopping)
    ? (result.shopping as AnyRec[]).slice(0, 12).map((s) => ({
        id: idOf(s.id ?? s._id),
        label: s.label,
        quantity: s.quantity,
        unit: s.unit,
        checked: s.checked,
      }))
    : [];
  return { query: result.query, food, places, items, shopping };
}

export function compactProduct(p: AnyRec) {
  return {
    id: idOf(p.id ?? p._id),
    name: p.name,
    brand: p.brand,
    barcode: p.barcode,
    unit: p.unit,
    minQuantity: p.minQuantity,
    description: p.description,
    defaultContainerId: idOf(p.defaultContainerId),
    marketIds: p.marketIds,
  };
}

export function compactLots(lots: unknown[]) {
  return (lots as AnyRec[]).map((l) => ({
    id: idOf(l.id ?? l._id),
    productId: idOf(l.productId),
    name: l.name ?? l.productName,
    quantity: l.quantity,
    unit: l.unit,
    expiresOn: l.expiresOn,
    openedOn: l.openedOn,
    containerId: idOf(l.containerId),
    place: l.place ?? l.breadcrumb ?? l.containerName,
  }));
}

export function compactContainers(containers: unknown[], rooms: unknown[] = []) {
  const roomNames = new Map<string, string>();
  for (const r of rooms as AnyRec[]) {
    const id = idOf(r.id ?? r._id);
    if (id && typeof r.name === 'string') roomNames.set(id, r.name);
  }
  return {
    rooms: (rooms as AnyRec[]).map((r) => ({
      id: idOf(r.id ?? r._id),
      name: r.name,
    })),
    containers: (containers as AnyRec[]).map((c) => {
      const roomId = idOf(c.roomId);
      return {
        id: idOf(c.id ?? c._id),
        name: c.name,
        kind: c.kind,
        roomId,
        room: roomId ? roomNames.get(roomId) : undefined,
        parentId: idOf(c.parentId),
      };
    }),
  };
}

export function compactItem(item: AnyRec) {
  return {
    id: idOf(item.id ?? item._id),
    name: item.name,
    tags: item.tags,
    notes: item.notes,
    containerId: idOf(item.containerId),
    attributes: item.attributes,
  };
}
