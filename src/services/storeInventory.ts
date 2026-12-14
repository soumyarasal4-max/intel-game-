export interface StorePcItem {
  id: string;
  sku: string;
  model: string;
  processor: string;
  hasNpu: boolean;
  inStock: boolean;
  quantity: number;
  aisle?: string;
  price?: string;
}

export interface StoreInventoryState {
  storeName: string;
  endpointUrl: string;
  source: 'unconfigured' | 'api' | 'manual_file';
  lastSyncedAt: number | null;
  error: string | null;
  items: StorePcItem[];
}

const INVENTORY_STORAGE_KEY = 'lean_rider_store_inventory_v1';

export function loadStoreInventory(): StoreInventoryState {
  try {
    const raw = localStorage.getItem(INVENTORY_STORAGE_KEY);
    if (!raw) {
      return {
        storeName: '',
        endpointUrl: '',
        source: 'unconfigured',
        lastSyncedAt: null,
        error: null,
        items: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoreInventoryState>;
    return {
      storeName: parsed.storeName ?? '',
      endpointUrl: parsed.endpointUrl ?? '',
      source: parsed.source ?? 'unconfigured',
      lastSyncedAt: parsed.lastSyncedAt ?? null,
      error: null,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return {
      storeName: '',
      endpointUrl: '',
      source: 'unconfigured',
      lastSyncedAt: null,
      error: null,
      items: [],
    };
  }
}

export function saveStoreInventory(state: StoreInventoryState): void {
  try {
    localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeRawItem(raw: Record<string, unknown>, idx: number): StorePcItem {
  const quantity = Number(raw.quantity ?? raw.stock ?? raw.count ?? (raw.inStock ? 1 : 0));
  const inStock =
    typeof raw.inStock === 'boolean'
      ? raw.inStock
      : typeof raw.available === 'boolean'
        ? raw.available
        : quantity > 0;
  const processor = String(raw.processor ?? raw.cpu ?? 'Unknown CPU');
  const hasNpu =
    typeof raw.hasNpu === 'boolean'
      ? raw.hasNpu
      : /core\s*ultra|ai\s*boost|npu/i.test(processor);

  return {
    id: String(raw.id ?? raw.sku ?? `pc-${idx}`),
    sku: String(raw.sku ?? `SKU-${idx + 1}`),
    model: String(raw.model ?? raw.name ?? 'Store PC'),
    processor,
    hasNpu,
    inStock,
    quantity: Number.isFinite(quantity) ? Math.max(0, quantity) : inStock ? 1 : 0,
    aisle: raw.aisle ? String(raw.aisle) : undefined,
    price: raw.price ? String(raw.price) : undefined,
  };
}

export async function fetchStoreInventoryFromUrl(url: string): Promise<{
  storeName: string;
  items: StorePcItem[];
}> {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error('Enter a valid store inventory API URL.');
  }
  const res = await fetch(trimmed, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Store API returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as unknown;

  if (Array.isArray(data)) {
    return {
      storeName: new URL(trimmed, window.location.origin).hostname,
      items: data.map((row, idx) => normalizeRawItem(row as Record<string, unknown>, idx)),
    };
  }

  const obj = data as Record<string, unknown>;
  const list = Array.isArray(obj.pcs)
    ? obj.pcs
    : Array.isArray(obj.items)
      ? obj.items
      : Array.isArray(obj.inventory)
        ? obj.inventory
        : [];

  return {
    storeName: String(obj.storeName ?? obj.store ?? 'Connected Store'),
    items: list.map((row, idx) => normalizeRawItem(row as Record<string, unknown>, idx)),
  };
}

export function parseCsvInventory(csvText: string): StorePcItem[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const items: StorePcItem[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const row: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });
    items.push(normalizeRawItem(row, i - 1));
  }
  return items;
}
