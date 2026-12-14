import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Link2,
  Plus,
  RefreshCw,
  Store,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  fetchStoreInventoryFromUrl,
  parseCsvInventory,
  saveStoreInventory,
  StoreInventoryState,
  StorePcItem,
} from '../services/storeInventory';

interface StoreInventoryModalProps {
  inventory: StoreInventoryState;
  onUpdateInventory: (next: StoreInventoryState) => void;
  onClose: () => void;
}

export const StoreInventoryModal: React.FC<StoreInventoryModalProps> = ({
  inventory,
  onUpdateInventory,
  onClose,
}) => {
  const [urlInput, setUrlInput] = useState(inventory.endpointUrl);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(inventory.error);
  const [showAddForm, setShowAddForm] = useState(false);

  const [newModel, setNewModel] = useState('');
  const [newSku, setNewSku] = useState('');
  const [newCpu, setNewCpu] = useState('');
  const [newQty, setNewQty] = useState('1');
  const [newAisle, setNewAisle] = useState('');
  const [newHasNpu, setNewHasNpu] = useState(true);

  const syncFromEndpoint = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const result = await fetchStoreInventoryFromUrl(urlInput);
      const next: StoreInventoryState = {
        storeName: result.storeName,
        endpointUrl: urlInput.trim(),
        source: 'api',
        lastSyncedAt: Date.now(),
        error: null,
        items: result.items,
      };
      saveStoreInventory(next);
      onUpdateInventory(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach store API';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      let items: StorePcItem[] = [];
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(text) as unknown;
        const arr = Array.isArray(parsed)
          ? parsed
          : Array.isArray((parsed as { items?: unknown[] }).items)
            ? (parsed as { items: unknown[] }).items
            : Array.isArray((parsed as { pcs?: unknown[] }).pcs)
              ? (parsed as { pcs: unknown[] }).pcs
              : [];
        items = arr.map((r, i) => {
          const rec = r as Record<string, unknown>;
          const qty = Number(rec.quantity ?? rec.stock ?? 0);
          return {
            id: String(rec.id ?? rec.sku ?? `file-${i}`),
            sku: String(rec.sku ?? `SKU-${i + 1}`),
            model: String(rec.model ?? rec.name ?? 'Store PC'),
            processor: String(rec.processor ?? rec.cpu ?? ''),
            hasNpu: Boolean(rec.hasNpu ?? /core\s*ultra|npu/i.test(String(rec.processor ?? ''))),
            inStock: typeof rec.inStock === 'boolean' ? rec.inStock : qty > 0,
            quantity: qty,
            aisle: rec.aisle ? String(rec.aisle) : undefined,
            price: rec.price ? String(rec.price) : undefined,
          };
        });
      } else {
        items = parseCsvInventory(text);
      }

      const next: StoreInventoryState = {
        storeName: file.name.replace(/\.(json|csv)$/i, ''),
        endpointUrl: '',
        source: 'manual_file',
        lastSyncedAt: Date.now(),
        error: null,
        items,
      };
      saveStoreInventory(next);
      onUpdateInventory(next);
    } catch {
      setError('Could not parse file. Upload valid JSON or CSV.');
    }
  };

  const handleAddManualPc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModel.trim()) return;
    const qty = Math.max(0, Number(newQty) || 0);
    const added: StorePcItem = {
      id: `${Date.now()}`,
      sku: newSku.trim() || `SKU-${inventory.items.length + 1}`,
      model: newModel.trim(),
      processor: newCpu.trim() || 'Intel Core Ultra',
      hasNpu: newHasNpu,
      inStock: qty > 0,
      quantity: qty,
      aisle: newAisle.trim() || undefined,
    };
    const next: StoreInventoryState = {
      ...inventory,
      storeName: inventory.storeName || 'In-Store Kiosk',
      source: 'manual_file',
      lastSyncedAt: Date.now(),
      items: [added, ...inventory.items],
    };
    saveStoreInventory(next);
    onUpdateInventory(next);
    setNewModel('');
    setNewSku('');
    setNewCpu('');
    setNewQty('1');
    setNewAisle('');
    setShowAddForm(false);
  };

  const toggleItemStock = (id: string) => {
    const nextItems = inventory.items.map((item) => {
      if (item.id !== id) return item;
      const nextStock = !item.inStock;
      return {
        ...item,
        inStock: nextStock,
        quantity: nextStock ? Math.max(1, item.quantity) : 0,
      };
    });
    const next: StoreInventoryState = {
      ...inventory,
      lastSyncedAt: Date.now(),
      items: nextItems,
    };
    saveStoreInventory(next);
    onUpdateInventory(next);
  };

  const availableCount = inventory.items.filter((i) => i.inStock).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-400">
              <Store className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-50">
                Store PC Availability
              </h2>
              <p className="text-xs text-slate-400">
                {inventory.items.length > 0
                  ? `${inventory.storeName || 'Store'} · ${availableCount} of ${inventory.items.length} models in stock`
                  : 'Connect your retail store POS API or import a stock sheet'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close store inventory"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Live API Connector + CSV/JSON Upload + Staff Add */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 items-center rounded-xl border border-slate-800 bg-slate-950/75 p-3.5">
          <form onSubmit={syncFromEndpoint} className="md:col-span-7 flex items-center gap-2">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://store-api.example/inventory.json"
                className="w-full min-h-[44px] rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Connect</span>
            </button>
          </form>

          <div className="md:col-span-5 flex items-center justify-end gap-2">
            <label className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap cursor-pointer">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Import CSV/JSON</span>
              <input
                type="file"
                accept=".json,.csv"
                onChange={handleFileImport}
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add PC</span>
            </button>
          </div>
        </div>

        {error && (
          <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        )}

        {/* Store Staff Quick Add Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddManualPc}
            className="grid grid-cols-2 sm:grid-cols-6 gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
          >
            <input
              type="text"
              required
              placeholder="PC Model"
              value={newModel}
              onChange={(e) => setNewModel(e.target.value)}
              className="col-span-2 min-h-[40px] rounded-lg border border-slate-700 bg-slate-900 px-3 text-slate-100"
            />
            <input
              type="text"
              placeholder="CPU (e.g. Core Ultra 7)"
              value={newCpu}
              onChange={(e) => setNewCpu(e.target.value)}
              className="col-span-2 min-h-[40px] rounded-lg border border-slate-700 bg-slate-900 px-3 text-slate-100"
            />
            <input
              type="number"
              min={0}
              placeholder="Qty"
              value={newQty}
              onChange={(e) => setNewQty(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-900 px-3 text-slate-100 font-mono-num"
            />
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-emerald-500 px-3 font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
            >
              Save
            </button>
            <input
              type="text"
              placeholder="SKU"
              value={newSku}
              onChange={(e) => setNewSku(e.target.value)}
              className="min-h-[36px] rounded-lg border border-slate-700 bg-slate-900 px-3 text-slate-100"
            />
            <input
              type="text"
              placeholder="Aisle / Bay"
              value={newAisle}
              onChange={(e) => setNewAisle(e.target.value)}
              className="min-h-[36px] rounded-lg border border-slate-700 bg-slate-900 px-3 text-slate-100"
            />
            <label className="col-span-2 flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={newHasNpu}
                onChange={(e) => setNewHasNpu(e.target.checked)}
                className="h-4 w-4 accent-sky-400"
              />
              <span>Intel AI Boost NPU Ready</span>
            </label>
          </form>
        )}

        {/* Inventory List */}
        {inventory.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/50 p-8 text-center space-y-2">
            <Store className="mx-auto h-8 w-8 text-slate-500" aria-hidden="true" />
            <div className="text-sm font-semibold text-slate-200">
              No store inventory connected yet
            </div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Paste your store’s live JSON inventory endpoint above, upload a CSV/JSON stock file (columns: sku, model, processor, quantity, aisle), or click Add PC at the counter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Model</th>
                  <th className="px-4 py-3 font-semibold">Processor</th>
                  <th className="px-4 py-3 font-semibold">Intel Mode</th>
                  <th className="px-4 py-3 font-semibold">Location</th>
                  <th className="px-4 py-3 font-semibold">Stock</th>
                  <th className="px-4 py-3 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {inventory.items.map((item) => (
                  <tr key={item.id} className="bg-slate-900/90 hover:bg-slate-800/60">
                    <td className="px-4 py-3 font-semibold text-slate-100">
                      <div>{item.model}</div>
                      <div className="font-mono-num text-[11px] text-slate-500">{item.sku}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{item.processor}</td>
                    <td className="px-4 py-3">
                      {item.hasNpu ? (
                        <span className="inline-flex items-center gap-1 text-sky-400 font-semibold">
                          <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>NPU Ready</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">Standard</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-300">{item.aisle ?? 'Display Bay'}</td>
                    <td className="px-4 py-3 font-mono-num text-slate-200">{item.quantity}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleItemStock(item.id)}
                        className={`inline-flex items-center gap-1.5 font-bold cursor-pointer ${
                          item.inStock ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {item.inStock ? (
                          <>
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>Available</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            <span>Out of Stock</span>
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
