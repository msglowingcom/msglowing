import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  Product,
  StorefrontSettings,
} from '../../types';
import {
  buildWhatsAppUrl,
  formatRs,
  getColorSwatchHex,
  getEffectivePrice,
  getProductColorOptions,
  normalizeSriLankaPhone,
  safeUrl,
} from '../../utils/formatters';
import {
  OrderLinkItem,
  parseOrderLinkFromLocation,
} from '../../utils/orderLinks';
import { placeCustomerOrder } from '../../lib/firestoreService';
import { extractFriendlyErrorMessage } from '../../lib/firestoreErrors';
import { CitySelect } from '../CitySelect';
import { DistrictSelect } from '../DistrictSelect';
import { WhatsAppIcon } from '../BrandIcons';

const BRAND_LOGO = './assets/aistudio/icon_c6e90e2b.png';

interface QuickOrderPageProps {
  products: Product[];
  loading: boolean;
  settings: StorefrontSettings;
  onBackToStore: () => void;
  onNotify: (text: string, tone: 'success' | 'error' | 'info') => void;
}

export function QuickOrderPage({
  products,
  loading,
  settings,
  onBackToStore,
  onNotify,
}: QuickOrderPageProps) {
  const initialPayload = useMemo(() => parseOrderLinkFromLocation(), []);
  const hasPrefilledItems = initialPayload.items.length > 0;

  const [items, setItems] = useState<OrderLinkItem[]>(initialPayload.items);
  const [showPicker, setShowPicker] = useState(!hasPrefilledItems);
  const [search, setSearch] = useState('');
  const [name, setName] = useState(initialPayload.customerName || '');
  const [phone, setPhone] = useState(initialPayload.customerPhone || '');
  const [address, setAddress] = useState('');
  const [district, setDistrict] = useState('');
  const [city, setCity] = useState('');
  const postalCode = '';
  const [notes, setNotes] = useState(initialPayload.note || '');
  const [submitting, setSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState<{
    orderNumber: string;
    total: number;
    items: OrderLinkItem[];
    deliveryFee: number;
  } | null>(null);

  const deliveryFee = Math.max(0, Number(settings.defaultDeliveryFee) || 0);

  const subtotal = useMemo(
    () => items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0),
    [items]
  );
  const appliedFee = items.length > 0 ? deliveryFee : 0;
  const totalCod = subtotal + appliedFee;

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.colors || '').toLowerCase().includes(q)
      );
    });
  }, [products, search]);

  function getProductImage(productId: string, color?: string): string {
    const product = products.find((p) => p.id === productId);
    if (!product) return '';
    if (color) {
      const variant = getProductColorOptions(product).find(
        (v) => v.color.toLowerCase() === color.toLowerCase()
      );
      if (variant?.image) return safeUrl(variant.image);
    }
    return safeUrl(product.images?.[0] || '');
  }

  function addProduct(product: Product, color?: string) {
    const chosenColor = color || getProductColorOptions(product)[0]?.color || '';
    const unitPrice = getEffectivePrice(product);
    setItems((prev) => {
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
    onNotify(`Added ${product.name}${chosenColor ? ` (${chosenColor})` : ''}.`, 'success');
  }

  function updateQty(idx: number, delta: number) {
    setItems((prev) =>
      prev
        .map((item, i) =>
          i === idx ? { ...item, qty: Math.max(0, Math.min(99, item.qty + delta)) } : item
        )
        .filter((item) => item.qty > 0)
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (items.length === 0) {
      onNotify('Please select at least one bag before placing your order.', 'error');
      setShowPicker(true);
      return;
    }
    const cleanPhone = normalizeSriLankaPhone(phone);
    if (name.trim().length < 2) {
      onNotify('Please enter your full name.', 'error');
      return;
    }
    if (!/^0\d{9}$/.test(cleanPhone) && cleanPhone.length < 9) {
      onNotify('Please enter a valid Sri Lanka phone number (e.g. 0771234567).', 'error');
      return;
    }
    if (address.trim().length < 4) {
      onNotify('Please enter your complete delivery address.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const orderNumber = await placeCustomerOrder({
        receiverName: name,
        receiverPhone: cleanPhone,
        deliveryAddress: address,
        district,
        city,
        postalCode,
        notes,
        deliveryFee: appliedFee,
        items: items.map((item) => ({
          productId: item.productId,
          name: item.color ? `${item.name} (${item.color})` : item.name,
          qty: item.qty,
          unitPrice: item.unitPrice,
          unitCost: 0,
        })),
      });

      setConfirmed({
        orderNumber,
        total: totalCod,
        items: [...items],
        deliveryFee: appliedFee,
      });
      onNotify(`Order ${orderNumber} placed!`, 'success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      onNotify(extractFriendlyErrorMessage(error), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#faf8f5] text-[#121110] flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#121110] text-white border-b border-[#c9a24b]/35 pt-[env(safe-area-inset-top)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToStore}
            className="inline-flex items-center gap-2 text-xs text-neutral-300 hover:text-[#d4b263] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">View Store</span>
          </button>

          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#faf8f5] border border-[#c9a24b]/40 overflow-hidden shrink-0">
              <img
                src={BRAND_LOGO}
                alt={`${settings.shopName} logo`}
                className="w-full h-full object-cover scale-105"
              />
            </div>
            <span className="font-display text-2xl leading-none text-white truncate">
              {settings.shopName}
            </span>
          </div>

          <a
            href={buildWhatsAppUrl(
              settings.whatsappNumber,
              `Hi ${settings.shopName}! I need help completing my order.`
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-[#d4b263] hover:text-white transition-colors shrink-0"
          >
            <WhatsAppIcon className="w-4 h-4" />
            <span className="hidden sm:inline">Help</span>
          </a>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 pb-16">
        {confirmed ? (
          <div className="max-w-lg mx-auto bg-white border border-[#e4ddd0] rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-sm">
            <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#9a7420]">
                Order Confirmed
              </p>
              <h1 className="font-display text-3xl sm:text-4xl text-[#121110]">
                Thank you for ordering!
              </h1>
              <p className="text-sm text-neutral-600">
                Your Cash on Delivery order has been received. We will confirm and dispatch it shortly.
              </p>
            </div>

            <div className="bg-[#faf8f5] rounded-xl p-4 text-left space-y-2 border border-[#e4ddd0]">
              <div className="flex items-center justify-between text-xs text-neutral-500">
                <span>Order Reference</span>
                <span className="font-mono font-semibold text-neutral-900 text-sm">
                  {confirmed.orderNumber}
                </span>
              </div>
              <div className="divide-y divide-[#ece5d8] pt-1">
                {confirmed.items.map((item, idx) => (
                  <div
                    key={`${item.name}-${idx}`}
                    className="py-2 flex items-center justify-between text-sm text-neutral-800 gap-2"
                  >
                    <span className="truncate">
                      {item.qty}x {item.name}
                      {item.color ? ` (${item.color})` : ''}
                    </span>
                    <span className="font-medium tabular-nums shrink-0">
                      {formatRs(item.unitPrice * item.qty)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="pt-2 border-t border-[#d8cfc0] space-y-1 text-xs text-neutral-600 tabular-nums">
                <div className="flex justify-between">
                  <span>Delivery Charge</span>
                  <span>{formatRs(confirmed.deliveryFee)}</span>
                </div>
                <div className="flex justify-between text-sm font-semibold text-[#121110] pt-1">
                  <span>Total Cash on Delivery</span>
                  <span>{formatRs(confirmed.total)}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <a
                href={buildWhatsAppUrl(
                  settings.whatsappNumber,
                  `Hi ${settings.shopName}, I submitted my order!\nOrder Ref: ${confirmed.orderNumber}\nTotal COD: ${formatRs(confirmed.total)}\nPlease confirm.`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3.5 px-5 rounded-xl bg-[#121110] text-white hover:bg-[#26231f] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 text-[#25D366]" />
                <span>Send Order Ref on WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={onBackToStore}
                className="w-full py-3 px-5 rounded-xl border border-[#d6ccba] bg-white text-[#121110] hover:bg-[#f4efe6] text-sm font-medium cursor-pointer transition-colors"
              >
                Browse Full Collection
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6 sm:space-y-8">
            <div className="text-center max-w-xl mx-auto space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#9a7420]">
                Cash on Delivery Form
              </p>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-medium text-[#121110] leading-[1.08]">
                Complete your order
              </h1>
              <p className="text-sm text-neutral-600">
                Enter your delivery details below — no card needed, pay only when your parcel arrives.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
              {/* Left: Items & Picker */}
              <div className="lg:col-span-5 space-y-4">
                <div className="bg-white border border-[#e4ddd0] rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-2xl text-[#121110]">
                      Your Order
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowPicker((v) => !v)}
                      className="text-xs font-semibold text-[#8a6518] hover:text-[#5c420b] cursor-pointer"
                    >
                      {showPicker ? 'Hide Catalog' : '+ Add / Change Bags'}
                    </button>
                  </div>

                  {items.length === 0 ? (
                    <div className="py-6 text-center space-y-2 bg-[#faf8f5] rounded-xl border border-dashed border-[#d8cfc0] px-4">
                      <ShoppingBag className="w-8 h-8 text-neutral-300 mx-auto" strokeWidth={1.4} />
                      <p className="text-xs text-neutral-600">
                        Select your favourite bag from the list below to continue.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#eee7da]">
                      {items.map((item, idx) => {
                        const img = getProductImage(item.productId, item.color);
                        return (
                          <div
                            key={`${item.productId}-${item.name}-${item.color || ''}-${idx}`}
                            className="py-3 flex items-center gap-3"
                          >
                            <div className="w-14 h-14 rounded-lg bg-[#f4efe6] overflow-hidden shrink-0 flex items-center justify-center border border-[#ece5d8]">
                              {img ? (
                                <img
                                  src={img}
                                  alt={item.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <ShoppingBag className="w-5 h-5 text-neutral-400" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-[#121110] truncate">
                                {item.name}
                              </p>
                              {item.color && (
                                <p className="text-[11px] text-neutral-600 flex items-center gap-1.5 mt-0.5">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                                    style={{ backgroundColor: getColorSwatchHex(item.color) }}
                                  />
                                  <span>{item.color}</span>
                                </p>
                              )}
                              <div className="flex items-center justify-between gap-2 mt-1.5">
                                <div className="inline-flex items-center border border-neutral-300 rounded-md">
                                  <button
                                    type="button"
                                    onClick={() => updateQty(idx, -1)}
                                    aria-label="Decrease quantity"
                                    className="w-6 h-6 flex items-center justify-center hover:bg-neutral-100 cursor-pointer"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="w-6 text-center text-xs font-semibold tabular-nums">
                                    {item.qty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => updateQty(idx, 1)}
                                    aria-label="Increase quantity"
                                    className="w-6 h-6 flex items-center justify-center hover:bg-neutral-100 cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                                <span className="text-xs font-semibold text-[#121110] tabular-nums">
                                  {formatRs(item.unitPrice * item.qty)}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="Remove item"
                              className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer self-start"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {items.length > 0 ? (
                    <div className="pt-3 border-t border-[#e4ddd0] space-y-1.5 text-sm tabular-nums">
                      <div className="flex justify-between text-neutral-600 text-xs">
                        <span>Subtotal</span>
                        <span>{formatRs(subtotal)}</span>
                      </div>
                      <div className="flex justify-between text-neutral-600 text-xs">
                        <span>Island-wide Delivery</span>
                        <span>{formatRs(appliedFee)}</span>
                      </div>
                      <div className="flex justify-between font-semibold text-[#121110] pt-1.5 border-t border-[#eee7da]">
                        <span>Total COD</span>
                        <span>{formatRs(totalCod)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-3 border-t border-[#e4ddd0] flex items-center justify-between text-xs text-neutral-600 tabular-nums">
                      <span>Island-wide Delivery Fee</span>
                      <span className="font-semibold text-[#121110]">{formatRs(deliveryFee)}</span>
                    </div>
                  )}

                  <div className="pt-2 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-neutral-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-[#9a7420]" />
                      Island-wide delivery
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#9a7420]" />
                      Pay on arrival
                    </span>
                  </div>
                </div>

                {/* Product Picker */}
                {showPicker && (
                  <div className="bg-white border border-[#e4ddd0] rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm">
                    <div className="relative">
                      <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search handbags, backpacks, wallets..."
                        className="w-full pl-9 pr-3 py-2 text-xs bg-[#faf8f5] border border-[#d9d0c1] rounded-lg focus:outline-none focus:border-[#9a7420]"
                      />
                    </div>
                    {loading ? (
                      <p className="text-xs text-neutral-500 py-6 text-center">Loading bags...</p>
                    ) : filteredProducts.length === 0 ? (
                      <p className="text-xs text-neutral-500 py-6 text-center">
                        No matching bags found.
                      </p>
                    ) : (
                      <div className="max-h-72 overflow-y-auto divide-y divide-[#eee7da]">
                        {filteredProducts.map((p) => {
                          const img = safeUrl(p.images?.[0] || '');
                          const variants = getProductColorOptions(p);
                          return (
                            <div key={p.id} className="py-2.5 flex items-start gap-3">
                              <div className="w-12 h-12 rounded-lg bg-[#f4efe6] overflow-hidden shrink-0 flex items-center justify-center">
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
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-semibold text-[#121110] truncate">
                                  {p.name}
                                </p>
                                <p className="text-[11px] text-neutral-600 tabular-nums">
                                  {formatRs(getEffectivePrice(p))}
                                </p>
                                <div className="flex flex-wrap gap-1 mt-1.5">
                                  {variants.length > 0 ? (
                                    variants.slice(0, 5).map((v) => (
                                      <button
                                        key={v.color}
                                        type="button"
                                        onClick={() => addProduct(p, v.color)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border border-[#d6ccba] bg-[#faf8f5] hover:bg-[#121110] hover:text-white hover:border-[#121110] rounded transition-colors cursor-pointer"
                                      >
                                        <span
                                          className="w-2 h-2 rounded-full border border-black/20"
                                          style={{ backgroundColor: getColorSwatchHex(v.color) }}
                                        />
                                        <span>+ {v.color}</span>
                                      </button>
                                    ))
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => addProduct(p)}
                                      className="px-2.5 py-0.5 text-[10px] font-semibold bg-[#121110] text-white rounded hover:bg-[#2a2723] cursor-pointer"
                                    >
                                      + Add Bag
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Right: Delivery Form */}
              <form
                onSubmit={handleSubmit}
                className="lg:col-span-7 bg-white border border-[#e4ddd0] rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm"
              >
                <h2 className="font-display text-2xl text-[#121110]">
                  Delivery Details
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="qo-name" className="block text-xs font-medium text-neutral-700 mb-1">
                      Full Name *
                    </label>
                    <input
                      id="qo-name"
                      type="text"
                      required
                      maxLength={120}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Nimal Perera"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#d6ccba] rounded-lg focus:outline-none focus:border-[#121110]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="qo-phone" className="block text-xs font-medium text-neutral-700 mb-1">
                      Phone Number *
                    </label>
                    <input
                      id="qo-phone"
                      type="tel"
                      required
                      maxLength={20}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="07XXXXXXXX"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#d6ccba] rounded-lg focus:outline-none focus:border-[#121110] tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="qo-address" className="block text-xs font-medium text-neutral-700 mb-1">
                      Delivery Address *
                    </label>
                    <textarea
                      id="qo-address"
                      required
                      rows={3}
                      maxLength={400}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="House number, street name, landmark"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#d6ccba] rounded-lg focus:outline-none focus:border-[#121110] resize-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="qo-district" className="block text-xs font-medium text-neutral-700 mb-1">
                      District *
                    </label>
                    <DistrictSelect
                      id="qo-district"
                      value={district}
                      onChange={(nextDistrict) => {
                        if (nextDistrict !== district) {
                          setDistrict(nextDistrict);
                          setCity('');
                        }
                      }}
                      className="w-full px-3 py-2.5 text-sm bg-white border border-[#d6ccba] rounded-lg focus:outline-none focus:border-[#121110]"
                    />
                  </div>

                  <div>
                    <label htmlFor="qo-city" className="block text-xs font-medium text-neutral-700 mb-1">
                      City / Town *
                    </label>
                    <CitySelect
                      id="qo-city"
                      district={district}
                      value={city}
                      onChange={setCity}
                      onDistrictSelect={setDistrict}
                      className="w-full px-3 py-2.5 text-sm bg-white border border-[#d6ccba] rounded-lg focus:outline-none focus:border-[#121110]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="qo-note" className="block text-xs font-medium text-neutral-700 mb-1">
                      Note (Optional)
                    </label>
                    <input
                      id="qo-note"
                      type="text"
                      maxLength={500}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Preferred time / landmark"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#d6ccba] rounded-lg focus:outline-none focus:border-[#121110]"
                    />
                  </div>
                </div>

                <div className="pt-2 space-y-2.5">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3.5 px-6 bg-[#121110] text-[#f6f1e7] hover:bg-[#26231f] text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting
                      ? 'Submitting Order...'
                      : items.length > 0
                        ? `Place Cash on Delivery Order — ${formatRs(totalCod)}`
                        : 'Select a Bag to Place Order'}
                  </button>
                  <p className="text-[11px] text-center text-neutral-500">
                    You will receive an order tracking reference right after submitting.
                  </p>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
