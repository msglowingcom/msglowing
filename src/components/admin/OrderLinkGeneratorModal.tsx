import { useMemo, useState } from 'react';
import {
  X,
  Link2,
  Copy,
  Check,
  Plus,
  Trash2,
  ExternalLink,
  Search,
  ShoppingBag,
  Lock,
} from 'lucide-react';
import { Product, StorefrontSettings } from '../../types';
import {
  buildWhatsAppUrl,
  formatRs,
  getEffectivePrice,
  getProductColorOptions,
  safeUrl,
} from '../../utils/formatters';
import { buildCustomerOrderLink, OrderLinkItem } from '../../utils/orderLinks';
import { WhatsAppIcon } from '../BrandIcons';

interface OrderLinkGeneratorModalProps {
  open: boolean;
  onClose: () => void;
  products: Product[];
  settings: StorefrontSettings;
  onNotify: (text: string, tone: 'success' | 'error' | 'info') => void;
}

export function OrderLinkGeneratorModal({
  open,
  onClose,
  products,
  settings,
  onNotify,
}: OrderLinkGeneratorModalProps) {
  const [mode, setMode] = useState<'prefilled' | 'general'>('prefilled');
  const [selectedItems, setSelectedItems] = useState<OrderLinkItem[]>([]);
  const [search, setSearch] = useState('');
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [customColor, setCustomColor] = useState('');
  const deliveryFee = Math.max(0, Number(settings.defaultDeliveryFee) || 0);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [note, setNote] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);

  const activeProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => p.active !== false)
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 30);
  }, [products, search]);

  const generatedLink = useMemo(() => {
    if (mode === 'general') {
      return buildCustomerOrderLink({ items: [] });
    }
    return buildCustomerOrderLink({
      items: selectedItems,
      note,
      customerName,
      customerPhone,
    });
  }, [mode, selectedItems, note, customerName, customerPhone]);

  const subtotal = useMemo(
    () => selectedItems.reduce((sum, i) => sum + i.unitPrice * i.qty, 0),
    [selectedItems]
  );
  const totalCod = subtotal + Math.max(0, deliveryFee);

  const whatsappMessage = useMemo(() => {
    const greeting = customerName.trim() ? `Hi ${customerName.trim()}!` : 'Hi!';
    if (mode === 'general' || selectedItems.length === 0) {
      return [
        `${greeting} Thank you for contacting ${settings.shopName}.`,
        'Please fill out your delivery details using the link below to confirm your Cash on Delivery order:',
        generatedLink,
      ].join('\n\n');
    }
    const itemsText = selectedItems
      .map((i) => {
        const label = i.color ? `${i.name} (${i.color})` : i.name;
        return `• ${i.qty}x ${label} — ${formatRs(i.unitPrice * i.qty)}`;
      })
      .join('\n');
    return [
      `${greeting} Here is your ${settings.shopName} order link:`,
      itemsText,
      `Total (incl. delivery ${formatRs(deliveryFee)}): ${formatRs(totalCod)}`,
      `Tap here to enter your name & address to confirm:\n${generatedLink}`,
    ].join('\n\n');
  }, [mode, customerName, settings.shopName, generatedLink, selectedItems, deliveryFee, totalCod]);

  if (!open) return null;

  function addCatalogProduct(product: Product, color?: string) {
    const unitPrice = getEffectivePrice(product);
    const chosenColor = color || getProductColorOptions(product)[0]?.color || '';
    setSelectedItems((prev) => {
      const idx = prev.findIndex(
        (i) => i.productId === product.id && (i.color || '') === chosenColor
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: Math.min(99, next[idx].qty + 1) };
        return next;
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          color: chosenColor || undefined,
          qty: 1,
          unitPrice,
        },
      ];
    });
  }

  function addCustomItem() {
    const cleanName = customName.trim();
    const price = Math.max(0, Math.round(Number(customPrice) || 0));
    if (!cleanName) {
      onNotify('Enter an item name first.', 'error');
      return;
    }
    setSelectedItems((prev) => [
      ...prev,
      {
        productId: '',
        name: cleanName.slice(0, 100),
        color: customColor.trim().slice(0, 40) || undefined,
        qty: 1,
        unitPrice: price,
      },
    ]);
    setCustomName('');
    setCustomPrice('');
    setCustomColor('');
  }

  function updateItemQty(idx: number, delta: number) {
    setSelectedItems((prev) =>
      prev
        .map((item, i) =>
          i === idx ? { ...item, qty: Math.max(0, Math.min(99, item.qty + delta)) } : item
        )
        .filter((item) => item.qty > 0)
    );
  }

  async function copyText(text: string, type: 'link' | 'msg') {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'link') {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2000);
        onNotify('Order link copied! Paste it in WhatsApp.', 'success');
      } else {
        setCopiedMessage(true);
        window.setTimeout(() => setCopiedMessage(false), 2000);
        onNotify('WhatsApp message with link copied.', 'success');
      }
    } catch {
      onNotify('Could not copy automatically. Please copy manually.', 'error');
    }
  }

  const sendUrl = customerPhone.trim()
    ? buildWhatsAppUrl(customerPhone.trim(), whatsappMessage)
    : `https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`;

  return (
    <div
      className="fixed inset-0 z-[140] bg-neutral-950/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-link-modal-title"
    >
      <div
        className="w-full max-w-3xl bg-[#faf8f5] rounded-t-2xl sm:rounded-2xl border border-[#e4ddd0] shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-[#121110] text-white border-b border-[#c9a24b]/30 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#d4b263]/15 border border-[#d4b263]/40 flex items-center justify-center text-[#d4b263] shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="order-link-modal-title"
                className="font-display text-2xl leading-none text-white"
              >
                WhatsApp Order Link
              </h2>
              <p className="text-[11px] text-neutral-400 mt-1 truncate">
                Share a mobile order form link — orders land straight in your Admin queue
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order link generator"
            className="w-9 h-9 rounded-full border border-white/15 flex items-center justify-center text-neutral-300 hover:text-white hover:border-white/40 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-neutral-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('prefilled')}
              className={`py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'prefilled'
                  ? 'bg-white text-neutral-900 shadow-sm'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Pre-filled Bag Link
            </button>
            <button
              type="button"
              onClick={() => setMode('general')}
              className={`py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'general'
                  ? 'bg-white text-neutral-900 shadow-sm'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              General Form Link
            </button>
          </div>

          {mode === 'general' ? (
            <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-2 text-xs text-neutral-600 leading-relaxed">
              <p className="font-semibold text-neutral-900 text-sm">
                Send this reusable link to any WhatsApp customer
              </p>
              <p>
                When customers tap <span className="font-mono text-neutral-900">{generatedLink}</span>, they can pick any active bag &amp; color from your store, enter their name, phone &amp; delivery address, and place the COD order right into your Admin Portal.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Catalog Picker */}
              <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-neutral-800">
                    1. Pick Bag(s) for This Customer
                  </label>
                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search bags..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-900"
                    />
                  </div>
                </div>

                <div className="max-h-44 overflow-y-auto divide-y divide-neutral-100 border border-neutral-200 rounded-lg">
                  {activeProducts.length === 0 ? (
                    <p className="p-3 text-xs text-neutral-500 text-center">No matching bags found.</p>
                  ) : (
                    activeProducts.map((p) => {
                      const img = safeUrl(p.images?.[0] || '');
                      const variants = getProductColorOptions(p);
                      return (
                        <div
                          key={p.id}
                          className="p-2.5 flex items-center justify-between gap-3 hover:bg-[#faf8f5]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-10 h-10 rounded-md bg-neutral-100 overflow-hidden shrink-0 flex items-center justify-center">
                              {img ? (
                                <img
                                  src={img}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <ShoppingBag className="w-4 h-4 text-neutral-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-neutral-900 truncate">
                                {p.name}
                              </p>
                              <p className="text-[11px] text-neutral-500 tabular-nums">
                                {formatRs(getEffectivePrice(p))}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-1 shrink-0 max-w-[55%]">
                            {variants.length > 0 ? (
                              variants.slice(0, 4).map((v) => (
                                <button
                                  key={v.color}
                                  type="button"
                                  onClick={() => addCatalogProduct(p, v.color)}
                                  className="px-2 py-1 text-[10px] font-medium border border-neutral-300 bg-white rounded hover:bg-neutral-900 hover:text-white hover:border-neutral-900 transition-colors cursor-pointer"
                                >
                                  + {v.color}
                                </button>
                              ))
                            ) : (
                              <button
                                type="button"
                                onClick={() => addCatalogProduct(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-neutral-900 text-white rounded hover:bg-neutral-800 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Add</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Custom Item */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-neutral-100">
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Or custom item name"
                    className="sm:col-span-5 px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={customColor}
                    onChange={(e) => setCustomColor(e.target.value)}
                    placeholder="Color"
                    className="sm:col-span-3 px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                  <input
                    type="number"
                    min={0}
                    value={customPrice}
                    onChange={(e) => setCustomPrice(e.target.value)}
                    placeholder="Price (Rs)"
                    className="sm:col-span-2 px-3 py-1.5 text-xs border border-neutral-300 rounded-lg tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={addCustomItem}
                    className="sm:col-span-2 py-1.5 px-3 bg-neutral-100 hover:bg-neutral-200 border border-neutral-300 text-neutral-900 text-xs font-medium rounded-lg cursor-pointer"
                  >
                    + Custom
                  </button>
                </div>
              </div>

              {/* Selected Items */}
              {selectedItems.length > 0 && (
                <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-neutral-800">
                      Selected Items ({selectedItems.reduce((s, i) => s + i.qty, 0)})
                    </span>
                    <span className="text-xs font-semibold text-neutral-900 tabular-nums">
                      Subtotal: {formatRs(subtotal)}
                    </span>
                  </div>
                  <div className="divide-y divide-neutral-100">
                    {selectedItems.map((item, idx) => (
                      <div
                        key={`${item.productId}-${item.name}-${item.color || ''}-${idx}`}
                        className="py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-neutral-900 truncate">
                            {item.name}
                            {item.color ? ` (${item.color})` : ''}
                          </p>
                          <p className="text-neutral-500 tabular-nums">
                            {formatRs(item.unitPrice)} each
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="inline-flex items-center border border-neutral-300 rounded">
                            <button
                              type="button"
                              onClick={() => updateItemQty(idx, -1)}
                              className="w-6 h-6 hover:bg-neutral-100 cursor-pointer"
                            >
                              -
                            </button>
                            <span className="w-6 text-center font-semibold tabular-nums">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateItemQty(idx, 1)}
                              className="w-6 h-6 hover:bg-neutral-100 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Remove item"
                            className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Optional Customer Info & Fee */}
              <div className="bg-white border border-neutral-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                    Delivery Fee (Auto · Storefront Setting)
                  </label>
                  <div
                    aria-readonly="true"
                    className="w-full px-3 py-2 text-xs bg-neutral-100 border border-neutral-200 rounded-lg text-neutral-800 flex items-center justify-between gap-2 tabular-nums select-none"
                  >
                    <span className="font-semibold">{formatRs(deliveryFee)}</span>
                    <span className="inline-flex items-center gap-1 text-[10px] text-neutral-500">
                      <Lock className="w-3 h-3" />
                      <span>Locked</span>
                    </span>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                    Customer WhatsApp # (Optional)
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="07XXXXXXXX (send directly)"
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                    Customer Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Pre-fill name"
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                    Short Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Discount applied"
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Output Link & Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-neutral-800">Generated Order Link</span>
              <a
                href={generatedLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#8a6518] hover:text-[#66490e]"
              >
                <span>Open Form</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex items-center gap-2 bg-white border border-neutral-300 rounded-lg p-2">
              <input
                type="text"
                readOnly
                value={generatedLink}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 text-xs font-mono text-neutral-800 bg-transparent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => copyText(generatedLink, 'link')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-neutral-900 text-white text-xs font-medium rounded-md hover:bg-neutral-800 cursor-pointer shrink-0"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-neutral-600">WhatsApp Message Preview</span>
            <pre className="p-3.5 rounded-xl bg-[#121110] text-[#f4efe6] font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all border border-[#c9a24b]/25">
              {whatsappMessage}
            </pre>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-white border-t border-[#e4ddd0] flex flex-col sm:flex-row gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => copyText(whatsappMessage, 'msg')}
            className="flex-1 py-3 px-4 border border-[#121110] text-[#121110] text-xs font-semibold rounded-lg hover:bg-[#f4efe6] transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {copiedMessage ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
            <span>{copiedMessage ? 'Message Copied!' : 'Copy Message + Link'}</span>
          </button>
          <a
            href={sendUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 py-3 px-4 bg-[#121110] text-[#f4efe6] hover:bg-[#26231f] text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            <WhatsAppIcon className="w-4 h-4 text-[#25D366]" />
            <span>
              {customerPhone.trim() ? 'Send to Customer on WhatsApp' : 'Share on WhatsApp'}
            </span>
          </a>
        </div>
      </div>
    </div>
  );
}
