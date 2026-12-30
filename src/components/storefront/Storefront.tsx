import { useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag,
  ArrowRight,
  ArrowUpRight,
  Search,
  Menu,
  X,
  ShieldCheck,
  Truck,
  Sparkles,
} from 'lucide-react';
import { CartItem, Product, StorefrontSettings } from '../../types';
import {
  buildWhatsAppUrl,
  formatRs,
  getCartItemKey,
  getColorSwatchHex,
  getEffectivePrice,
  hasActiveOffer,
  safeUrl,
} from '../../utils/formatters';
import {
  buildItemListJsonLd,
  buildProductSchema,
  buildProductUrl,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  DEFAULT_TITLE,
  getDiscountPercent,
  setJsonLdScript,
  SITE_ORIGIN,
  syncPageMeta,
} from '../../utils/seo';
import { PWAInstallButton } from '../PWAInstallButton';
import { WhatsAppIcon, FacebookIcon, TikTokIcon } from '../BrandIcons';
import { ProductModal } from './ProductModal';
import { CartDrawer } from './CartDrawer';
import { OrderTrackerSection } from './OrderTrackerSection';
import { TikTokShowcaseSection } from './TikTokShowcaseSection';
import { extractTikTokHandle, sanitizeTikTokUrl } from '../../utils/tiktok';

const HERO_IMAGE = './src/assets/images/ms_glowing_hero_cover_1798123556884.jpg';
const BRAND_LOGO = './assets/aistudio/icon_c6e90e2b.png';
const DEVELOPER_NAME = 'Prabhahth Sudarsha';
const DEVELOPER_PHONE_DISPLAY = '071 3422529';
const DEVELOPER_PHONE_RAW = '0713422529';

function formatDisplayPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('94') && digits.length === 11) {
    return `+94 ${digits.slice(2, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return `+94 ${digits.slice(1, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  return String(raw || '').trim();
}

interface StorefrontProps {
  products: Product[];
  loading: boolean;
  settings: StorefrontSettings;
  onOpenAdmin: () => void;
  onNotify: (text: string, tone: 'success' | 'error' | 'info') => void;
}

export function Storefront({
  products,
  loading,
  settings,
  onOpenAdmin,
  onNotify,
}: StorefrontProps) {
  const [activeCategory, setActiveCategory] = useState('All');
  const [searchTerm, setSearchTerm] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('q') || '';
  });
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedInitialColor, setSelectedInitialColor] = useState<string>('');
  const [handledDeepLink, setHandledDeepLink] = useState(false);
  const [cardActiveColor, setCardActiveColor] = useState<Record<string, string>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('ms_glowing_cart_v2');
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('ms_glowing_cart_v2', JSON.stringify(cart));
    } catch {
      // Ignore storage errors
    }
  }, [cart]);

  // Open product automatically when arriving via a shareable ?product= link
  useEffect(() => {
    if (handledDeepLink || !products.length || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const slugOrId = (params.get('product') || '').trim().toLowerCase();
    const colorParam = (params.get('color') || '').trim();
    if (!slugOrId) {
      setHandledDeepLink(true);
      return;
    }
    const found = products.find(
      (p) => (p.slug || '').toLowerCase() === slugOrId || p.id.toLowerCase() === slugOrId
    );
    if (found) {
      setSelectedInitialColor(colorParam);
      setSelectedProduct(found);
    }
    setHandledDeepLink(true);
  }, [products, handledDeepLink]);

  // Dynamic Schema.org ItemList JSON-LD for Google SEO
  useEffect(() => {
    if (!products.length) return;
    setJsonLdScript('ms-glowing-products-jsonld', buildItemListJsonLd(products, settings));
    return () => {
      setJsonLdScript('ms-glowing-products-jsonld', null);
    };
  }, [products, settings]);

  // Dynamic per-product SEO metadata, canonical URL, and Product JSON-LD
  useEffect(() => {
    if (selectedProduct) {
      const priceNow = getEffectivePrice(selectedProduct);
      const productUrl = buildProductUrl(selectedProduct, selectedInitialColor);
      const firstImg =
        selectedProduct.colorVariants?.find((v) => v.color === selectedInitialColor)?.image ||
        selectedProduct.images?.[0] ||
        DEFAULT_OG_IMAGE;
      syncPageMeta({
        title: `${selectedProduct.name} – ${formatRs(priceNow)} | ${settings.shopName}`,
        description:
          selectedProduct.description?.trim() ||
          `Buy ${selectedProduct.name} (${selectedProduct.category}) in Sri Lanka at ${settings.shopName} for ${formatRs(priceNow)}. Cash on Delivery with fast island-wide shipping.`,
        url: productUrl,
        image: firstImg,
        type: 'product',
      });
      setJsonLdScript('ms-glowing-active-product-jsonld', {
        '@context': 'https://schema.org',
        ...buildProductSchema(selectedProduct, settings),
      });
      if (typeof window !== 'undefined') {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('product', selectedProduct.slug || selectedProduct.id);
        if (selectedInitialColor) nextUrl.searchParams.set('color', selectedInitialColor);
        else nextUrl.searchParams.delete('color');
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      }
      return;
    }

    syncPageMeta({
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      url: `${SITE_ORIGIN}/`,
      image: DEFAULT_OG_IMAGE,
      type: 'website',
    });
    setJsonLdScript('ms-glowing-active-product-jsonld', null);
    if (handledDeepLink && typeof window !== 'undefined') {
      const nextUrl = new URL(window.location.href);
      if (nextUrl.searchParams.has('product') || nextUrl.searchParams.has('color')) {
        nextUrl.searchParams.delete('product');
        nextUrl.searchParams.delete('color');
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      }
    }
  }, [selectedProduct, selectedInitialColor, settings, handledDeepLink]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    return ['All', ...unique];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products
      .filter((p) => activeCategory === 'All' || p.category === activeCategory)
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.material || '').toLowerCase().includes(q) ||
          (p.colors || '').toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(b.featured) - Number(a.featured));
  }, [products, activeCategory, searchTerm]);

  const showColorsAsCards = settings.showColorsAsCards !== false;

  const displayCards = useMemo(() => {
    if (!showColorsAsCards) {
      return filteredProducts.map((product) => ({
        key: product.id,
        product,
        variantColor: '',
        variantImage: '',
        variantStock: undefined as number | undefined,
        isSplitCard: false,
      }));
    }

    const q = searchTerm.trim().toLowerCase();
    const out: Array<{
      key: string;
      product: Product;
      variantColor: string;
      variantImage: string;
      variantStock: number | undefined;
      isSplitCard: boolean;
    }> = [];

    for (const product of filteredProducts) {
      const variants = product.colorVariants || [];
      if (variants.length <= 1) {
        out.push({
          key: product.id,
          product,
          variantColor: variants[0]?.color || '',
          variantImage: variants[0]?.image || '',
          variantStock: variants[0]?.stock,
          isSplitCard: false,
        });
        continue;
      }

      const productFieldsMatch =
        !q ||
        product.name.toLowerCase().includes(q) ||
        product.category.toLowerCase().includes(q) ||
        (product.material || '').toLowerCase().includes(q) ||
        (product.description || '').toLowerCase().includes(q);

      const matchingVariants = productFieldsMatch
        ? variants
        : variants.filter((v) => v.color.toLowerCase().includes(q));

      const finalVariants = matchingVariants.length > 0 ? matchingVariants : variants;

      for (const v of finalVariants) {
        out.push({
          key: `${product.id}::${v.color.toLowerCase()}`,
          product,
          variantColor: v.color,
          variantImage: v.image || '',
          variantStock: v.stock,
          isSplitCard: true,
        });
      }
    }

    return out;
  }, [filteredProducts, showColorsAsCards, searchTerm]);

  const gridClass =
    displayCards.length === 1
      ? 'grid grid-cols-1 max-w-sm mx-auto gap-6'
      : displayCards.length === 2
        ? 'grid grid-cols-2 max-w-2xl mx-auto gap-x-3.5 gap-y-7 sm:gap-x-6 sm:gap-y-10'
        : displayCards.length === 3
          ? 'grid grid-cols-2 lg:grid-cols-3 max-w-5xl mx-auto gap-x-3.5 gap-y-7 sm:gap-x-6 sm:gap-y-10'
          : 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3.5 gap-y-7 sm:gap-x-5 sm:gap-y-10 lg:gap-x-7 lg:gap-y-12';

  const totalBagCount = cart.reduce((sum, item) => sum + item.qty, 0);

  function addToCart(product: Product, qty: number, color?: string, imageOverride?: string) {
    const cleanColor = color?.trim() || undefined;
    const variant = cleanColor
      ? (product.colorVariants || []).find(
          (v) => v.color.trim().toLowerCase() === cleanColor.toLowerCase()
        )
      : undefined;
    const maxStock =
      typeof variant?.stock === 'number' ? variant.stock : product.stock;
    const itemKey = getCartItemKey({ productId: product.id, color: cleanColor });

    setCart((prev) => {
      const existing = prev.find((i) => getCartItemKey(i) === itemKey);
      const effectivePrice = getEffectivePrice(product);
      const image = imageOverride || safeUrl(variant?.image || product.images?.[0] || '');
      if (existing) {
        const nextQty = Math.min(maxStock, existing.qty + qty);
        return prev.map((i) =>
          getCartItemKey(i) === itemKey
            ? { ...i, qty: nextQty, price: effectivePrice, maxStock, image }
            : i
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          ...(cleanColor ? { color: cleanColor } : {}),
          price: effectivePrice,
          image,
          qty: Math.min(maxStock, qty),
          maxStock,
        },
      ];
    });
    onNotify(
      `${product.name}${cleanColor ? ` (${cleanColor})` : ''} added to your bag.`,
      'success'
    );
    setCartOpen(true);
  }

  function updateQty(cartKey: string, nextQty: number) {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((i) => getCartItemKey(i) !== cartKey));
      return;
    }
    setCart((prev) =>
      prev.map((i) => (getCartItemKey(i) === cartKey ? { ...i, qty: nextQty } : i))
    );
  }

  function removeItem(cartKey: string) {
    setCart((prev) => prev.filter((i) => getCartItemKey(i) !== cartKey));
  }

  const navLinks = [
    { href: '#collection', label: 'Collection' },
    { href: '#track', label: 'Track Order' },
    { href: '#about', label: 'Atelier' },
    { href: '#contact', label: 'Contact' },
  ];

  return (
    <div className="min-h-screen bg-[#faf8f5] text-[#141311] flex flex-col overflow-x-clip">
      {/* Safe-Area Top Strip for iOS standalone PWAs (0px when not needed) */}
      <div className="sticky top-0 z-[55] h-[env(safe-area-inset-top)] bg-[#121110]" aria-hidden="true" />

      {/* Subtle Top Announcement Strip */}
      <div className="bg-[#121110] text-[#e8d9b5] border-b border-[#c9a24b]/20 text-[10px] sm:text-[11px] tracking-[0.14em] uppercase text-center py-2 px-4">
        Island-wide Cash on Delivery · 24–48h Tracked Dispatch · All 25 Districts
      </div>

      {/* Responsive Sticky Top Bar */}
      <header className="sticky top-[env(safe-area-inset-top)] z-50 bg-[#faf8f5]/95 backdrop-blur-md border-b border-[#e5dfd3]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-3 sm:gap-6">
          {/* Brand Logo */}
          <a
            href="#top"
            className="flex items-center gap-2.5 sm:gap-3 shrink-0 min-w-0 group"
          >
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#f5f5f5] border border-[#dfd8ca] overflow-hidden shrink-0 shadow-xs">
              <img
                src={BRAND_LOGO}
                alt={`${settings.shopName} logo`}
                className="w-full h-full object-cover scale-105"
              />
            </div>
            <div className="leading-tight min-w-0">
              <span className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#121110] flex items-center gap-1.5 whitespace-nowrap">
                <span>{settings.shopName}</span>
                <span className="w-1.5 h-1.5 rounded-full bg-[#b8923a]" aria-hidden="true" />
              </span>
              <span className="hidden sm:block text-[10px] uppercase tracking-[0.18em] text-[#8c7a5b]">
                Luxury Bags · Sri Lanka
              </span>
            </div>
          </a>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-7 lg:gap-8 text-[13px] tracking-[0.04em] font-medium text-neutral-600">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="hover:text-[#121110] transition-colors whitespace-nowrap shrink-0"
              >
                {link.label}
              </a>
            ))}
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton variant="header" label="Install App" />
            </div>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="px-3 sm:px-4 py-2 bg-[#121110] text-[#f6f1e7] text-xs font-medium tracking-[0.03em] rounded-lg hover:bg-[#26231f] transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 sm:gap-2 cursor-pointer tabular-nums border border-[#c9a24b]/30"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#d4b263]" />
              <span>Bag ({totalBagCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden w-9 h-9 rounded-lg border border-[#d9d0c1] bg-white flex items-center justify-center text-[#121110] hover:bg-[#f2ece0] cursor-pointer shrink-0"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#e5dfd3] bg-[#faf8f5] px-4 py-4 space-y-3 shadow-lg">
            <nav className="flex flex-col divide-y divide-[#ece5d8]">
              {navLinks.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-3 text-sm font-medium text-[#121110] hover:text-[#9a7420] flex items-center justify-between"
                >
                  <span>{link.label}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#9a7420]" />
                </a>
              ))}
            </nav>

            <div className="pt-2 flex flex-col gap-2">
              <PWAInstallButton variant="card" label="Install Mobile App" />
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={buildWhatsAppUrl(
                    settings.whatsappNumber,
                    'Hi MS Glowing! I would like to know more about your bag collection.'
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 border border-[#c9a24b]/60 bg-white text-[#121110] text-xs font-medium rounded-lg flex items-center justify-center gap-1.5"
                >
                  <WhatsAppIcon className="w-4 h-4 text-[#25D366] shrink-0" />
                  <span>WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAdmin();
                  }}
                  className="py-2.5 px-3 border border-[#d9d0c1] bg-white text-[#121110] text-xs font-medium rounded-lg cursor-pointer"
                >
                  Staff Portal
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      <main id="top" className="flex-1">
        {/* Section 1: Luminous Ivory, Marble & Antique Gold Signature Hero */}
        <section className="relative bg-[#faf7f2] border-b border-[#e5dcc9] overflow-hidden group/hero">
          {/* Desktop Full-Bleed Animated Editorial Background */}
          <div className="hidden lg:block absolute inset-0 overflow-hidden pointer-events-none">
            <img
              src={HERO_IMAGE}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-right hero-ken-burns transition-transform duration-700 ease-out group-hover/hero:scale-[1.03]"
            />
            {/* Seamless warm ivory gradient ensuring crisp WCAG AA text legibility */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, #faf7f2 0%, rgba(250,247,242,0.97) 33%, rgba(250,247,242,0.72) 48%, rgba(250,247,242,0.08) 64%, rgba(250,247,242,0) 100%)',
              }}
            />
          </div>

          <div className="relative max-w-7xl mx-auto px-0 lg:px-8">
            {/* Mobile / Tablet Featured Bags Visual with Smooth Bottom Ivory Fade */}
            <div className="lg:hidden relative">
              <div className="relative w-full h-[330px] sm:h-[420px] overflow-hidden bg-[#f4efe7]">
                <img
                  src={HERO_IMAGE}
                  alt="MS Glowing signature crescent shoulder handbags in Black, Dusty Pink, and Pearl White with silk scarf bows"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-[72%_28%] hero-ken-burns"
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(250,247,242,0.02) 0%, rgba(250,247,242,0.06) 40%, rgba(250,247,242,0.68) 74%, #faf7f2 100%)',
                  }}
                />
              </div>
            </div>

            {/* Hero Editorial Copy & Primary Action (Overlaps faded image edge on mobile) */}
            <div className="relative z-10 -mt-20 sm:-mt-24 lg:mt-0 px-4 sm:px-6 lg:px-0 pb-7 sm:pb-10 lg:py-24 xl:py-28 lg:max-w-[500px] xl:max-w-[540px] flex flex-col items-center text-center lg:items-start lg:text-left justify-center space-y-3 sm:space-y-4 lg:space-y-5">
              <div className="hero-fade-up flex items-center gap-2 text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.2em] text-[#8d6b20]">
                <span>Modern Fashion for the Independent</span>
              </div>

              <h1 className="hero-fade-up hero-delay-1 font-display text-[2.1rem] sm:text-[2.75rem] lg:text-[3.75rem] xl:text-[4.15rem] font-semibold leading-[1.04] tracking-tight text-balance text-[#1f1c18]">
                <span className="bg-gradient-to-r from-[#8f6a1c] via-[#b8923a] to-[#9c7624] bg-clip-text text-transparent">
                  The Signature
                </span>
                <br />
                <span>Handbag Collection</span>
              </h1>

              <p className="hero-fade-up hero-delay-2 text-[13px] sm:text-base text-[#4f483e] leading-relaxed max-w-sm sm:max-w-md">
                Discover the perfect blend of elegance and everyday style. Structured silk-scarf bags with island-wide Cash on Delivery.
              </p>

              {/* Subtle Interactive Shade Line */}
              <div className="hero-fade-up hero-delay-2 flex flex-wrap items-center justify-center lg:justify-start gap-x-3.5 gap-y-1.5 text-[11px] sm:text-xs text-[#5e5446]">
                {[
                  { label: 'Black', hex: '#1a1918' },
                  { label: 'Dusty Pink', hex: '#d49aa3' },
                  { label: 'Pearl White', hex: '#f7f6f2' },
                ].map((shade) => (
                  <a
                    key={shade.label}
                    href="#collection"
                    className="inline-flex items-center gap-1.5 hover:text-[#121110] transition-colors group"
                  >
                    <span
                      className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border border-black/25 shadow-xs transition-transform duration-200 group-hover:scale-125"
                      style={{ backgroundColor: shade.hex }}
                      aria-hidden="true"
                    />
                    <span>{shade.label}</span>
                  </a>
                ))}
              </div>

              <div className="hero-fade-up hero-delay-3 flex flex-row items-center justify-center lg:justify-start gap-3 sm:gap-5 pt-1 w-full lg:w-auto">
                <a
                  href="#collection"
                  className="btn-gold-shimmer inline-flex items-center justify-center gap-2 px-6 sm:px-7 py-3 sm:py-3.5 bg-gradient-to-r from-[#9e7825] via-[#b8923a] to-[#a6802b] text-white text-xs sm:text-sm font-semibold tracking-[0.08em] uppercase rounded-full shadow-md shadow-[#8a661b]/25 hover:shadow-lg hover:shadow-[#8a661b]/35 hover:-translate-y-0.5 active:translate-y-0 transition-all whitespace-nowrap group"
                >
                  <span>Shop Now</span>
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform duration-200 group-hover:translate-x-1" />
                </a>
                <a
                  href="#track"
                  className="inline-flex items-center justify-center py-2 px-1 text-xs sm:text-sm font-medium text-[#3b342b] hover:text-[#8f6a1c] underline underline-offset-4 decoration-[#c9a24b]/70 transition-colors whitespace-nowrap"
                >
                  Track an order
                </a>
              </div>

              {/* Clean Trust Strip */}
              <div className="hero-fade-up hero-delay-4 grid grid-cols-3 gap-3 sm:gap-4 pt-4 lg:pt-5 border-t border-[#e2d8c5] w-full max-w-sm sm:max-w-md">
                <div>
                  <p className="font-display text-lg sm:text-2xl font-semibold text-[#1f1c18] tabular-nums">
                    24–48h
                  </p>
                  <p className="text-[10px] sm:text-[11px] text-[#6d6253]">Fast dispatch</p>
                </div>
                <div>
                  <p className="font-display text-lg sm:text-2xl font-semibold text-[#1f1c18]">
                    COD
                  </p>
                  <p className="text-[10px] sm:text-[11px] text-[#6d6253]">Pay on delivery</p>
                </div>
                <div>
                  <p className="font-display text-lg sm:text-2xl font-semibold text-[#1f1c18] tabular-nums">
                    25
                  </p>
                  <p className="text-[10px] sm:text-[11px] text-[#6d6253]">Districts covered</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Featured Product Collection */}
        <section id="collection" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16 md:py-20">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 sm:gap-6 mb-8 sm:mb-12 pb-5 sm:pb-6 border-b border-[#e5dfd3]">
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#9a7420]">
                Curated Catalog
              </p>
              <h2 className="font-display text-3xl sm:text-4xl lg:text-5xl font-medium text-[#121110]">
                Signature Collection
              </h2>
              <p className="text-xs sm:text-sm text-neutral-500 max-w-lg">
                Real dimensions, material details, and island-wide Cash on Delivery on every piece.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto min-w-0">
              <div className="relative w-full sm:w-60 shrink-0">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search style, color, material..."
                  aria-label="Search bags"
                  className="pl-9 pr-4 py-2.5 sm:py-2 text-sm bg-white border border-[#d9d0c1] rounded-lg focus:outline-none focus:border-[#9a7420] w-full"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#efeae0] rounded-lg overflow-x-auto no-scrollbar border border-[#e2dacb] max-w-full">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeCategory === cat
                        ? 'bg-[#121110] text-[#f6f1e7] shadow-sm'
                        : 'text-neutral-600 hover:text-[#121110]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-6">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="space-y-2.5 sm:space-y-3 animate-pulse">
                  <div className="aspect-square bg-[#ece6da] rounded-xl" />
                  <div className="h-3 bg-[#ece6da] rounded w-1/3" />
                  <div className="h-4 bg-[#ece6da] rounded w-3/4" />
                  <div className="h-4 bg-[#ece6da] rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : displayCards.length === 0 ? (
            <div className="py-16 sm:py-20 px-4 text-center bg-white border border-[#e5dfd3] rounded-2xl">
              <ShoppingBag className="w-10 h-10 text-neutral-300 mx-auto mb-3" strokeWidth={1.25} />
              <h3 className="font-display text-2xl text-neutral-900 mb-1">
                {products.length === 0 ? 'Collection arriving soon' : 'No matching bags found'}
              </h3>
              <p className="text-sm text-neutral-500 max-w-md mx-auto">
                {products.length === 0
                  ? 'New pieces are being added to our catalog. Message us on WhatsApp for inquiries.'
                  : 'Try clearing your search or selecting another category.'}
              </p>
            </div>
          ) : (
            <div className={gridClass}>
              {displayCards.map((card) => {
                const { product, isSplitCard } = card;
                const variants = product.colorVariants || [];
                const activeColorName = isSplitCard
                  ? card.variantColor
                  : cardActiveColor[product.id] || card.variantColor || '';
                const activeVariant = activeColorName
                  ? variants.find((v) => v.color === activeColorName)
                  : undefined;
                const variantImg = safeUrl(
                  (isSplitCard ? card.variantImage : activeVariant?.image) || ''
                );
                const imgPrimary = variantImg || safeUrl(product.images?.[0] || '');
                const imgSecondary = variantImg ? '' : safeUrl(product.images?.[1] || '');
                const onSale = hasActiveOffer(product);
                const discountPct = onSale ? getDiscountPercent(product) : 0;
                const priceNow = getEffectivePrice(product);
                const effectiveStock = isSplitCard
                  ? typeof card.variantStock === 'number'
                    ? card.variantStock
                    : product.stock
                  : product.stock;
                const outOfStock = effectiveStock <= 0;
                const isLowStock =
                  !outOfStock && effectiveStock <= Math.max(1, product.lowStockThreshold || 3);

                return (
                  <article
                    key={card.key}
                    onClick={() => {
                      setSelectedInitialColor(activeColorName);
                      setSelectedProduct(product);
                    }}
                    className="group cursor-pointer flex flex-col bg-white rounded-2xl border border-[#ebe4d7] p-2 sm:p-2.5 hover:border-[#c9a24b]/70 hover:-translate-y-1 hover:shadow-xl hover:shadow-[#8a6a2a]/10 transition-all duration-300 ease-out"
                  >
                    <div className="aspect-square w-full overflow-hidden rounded-xl bg-[#efeae0] relative mb-2.5 sm:mb-3.5">
                      {imgPrimary ? (
                        <>
                          <img
                            src={imgPrimary}
                            alt={
                              activeColorName
                                ? `${product.name} - ${activeColorName}`
                                : product.name
                            }
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            className={`w-full h-full object-cover transition-all duration-500 ${
                              imgSecondary
                                ? 'group-hover:opacity-0 group-hover:scale-[1.03]'
                                : 'group-hover:scale-[1.04]'
                            }`}
                          />
                          {imgSecondary && (
                            <img
                              src={imgSecondary}
                              alt={`${product.name} studio detail`}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="w-full h-full object-cover absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500"
                            />
                          )}
                        </>
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-neutral-400">
                          <ShoppingBag className="w-10 h-10 sm:w-12 sm:h-12" strokeWidth={1.25} />
                        </div>
                      )}
                      {onSale && !outOfStock ? (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#121110]/90 text-[#e8d9b5] text-[10px] font-semibold tracking-wider uppercase backdrop-blur-xs">
                          {discountPct > 0 ? `Save ${discountPct}%` : 'Offer'}
                        </span>
                      ) : (
                        product.featured &&
                        !outOfStock && (
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#9a7420]/90 text-white text-[10px] font-semibold tracking-wider uppercase backdrop-blur-xs">
                            Top Pick
                          </span>
                        )
                      )}
                      {outOfStock && (
                        <div className="absolute inset-0 bg-neutral-950/60 flex items-center justify-center text-white text-[11px] tracking-wider uppercase font-medium">
                          Sold Out
                        </div>
                      )}
                    </div>

                    <div className="px-1 pb-1 flex flex-col flex-1">
                      <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.12em] text-[#8c7a5b] truncate mb-0.5">
                        {product.category}
                      </p>

                      <h3 className="font-display text-base sm:text-xl font-semibold text-[#121110] group-hover:text-[#9a7420] transition-colors line-clamp-1 leading-snug">
                        {product.name}
                      </h3>

                      {isSplitCard ? (
                        <div className="flex items-center justify-between gap-2 mt-1.5">
                          <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-neutral-700 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full border border-black/25 shrink-0"
                              style={{ backgroundColor: getColorSwatchHex(activeColorName) }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{activeColorName}</span>
                          </span>
                          {variants.length > 1 && (
                            <span className="inline-flex items-center gap-1 shrink-0">
                              {variants.slice(0, 5).map((v) => (
                                <button
                                  key={v.color}
                                  type="button"
                                  title={`View ${v.color}`}
                                  aria-label={`View ${product.name} in ${v.color}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedInitialColor(v.color);
                                    setSelectedProduct(product);
                                  }}
                                  className={`w-2.5 h-2.5 rounded-full border cursor-pointer transition-transform hover:scale-125 ${
                                    v.color === activeColorName
                                      ? 'border-[#121110] scale-110'
                                      : 'border-black/20 opacity-60 hover:opacity-100'
                                  }`}
                                  style={{ backgroundColor: getColorSwatchHex(v.color) }}
                                />
                              ))}
                            </span>
                          )}
                        </div>
                      ) : variants.length > 0 ? (
                        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                          {variants.slice(0, 6).map((v) => {
                            const isSelected = activeColorName
                              ? activeColorName === v.color
                              : variants[0]?.color === v.color && !activeColorName;
                            return (
                              <button
                                key={v.color}
                                type="button"
                                title={
                                  typeof v.stock === 'number'
                                    ? `${v.color} (${v.stock > 0 ? `${v.stock} left` : 'Sold out'})`
                                    : v.color
                                }
                                aria-label={`Preview ${product.name} in ${v.color}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCardActiveColor((prev) => ({
                                    ...prev,
                                    [product.id]: v.color,
                                  }));
                                }}
                                className={`w-4 h-4 rounded-full border cursor-pointer transition-transform ${
                                  isSelected
                                    ? 'border-[#121110] ring-2 ring-[#c9a24b]/60 scale-110'
                                    : 'border-black/20 hover:scale-110'
                                }`}
                                style={{ backgroundColor: getColorSwatchHex(v.color) }}
                              />
                            );
                          })}
                          {variants.length > 6 && (
                            <span className="text-[10px] text-neutral-400">
                              +{variants.length - 6}
                            </span>
                          )}
                          <span className="text-[10px] text-neutral-500 ml-0.5 truncate">
                            {variants.length} {variants.length === 1 ? 'color' : 'colors'}
                          </span>
                        </div>
                      ) : (
                        (product.colors || product.material) && (
                          <p className="text-[11px] sm:text-xs text-neutral-500 line-clamp-1 mt-0.5">
                            {product.colors || product.material}
                          </p>
                        )
                      )}

                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 tabular-nums mt-auto pt-2.5 border-t border-[#f2ece0]">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-xs sm:text-sm font-semibold text-[#121110]">
                            {formatRs(priceNow)}
                          </span>
                          {onSale && (
                            <span className="text-[11px] sm:text-xs text-neutral-400 line-through">
                              {formatRs(product.price)}
                            </span>
                          )}
                        </div>
                        {isLowStock && (
                          <span className="text-[10px] font-semibold text-amber-700 whitespace-nowrap">
                            Only {effectiveStock} left
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 3: Atelier & Service Guarantees */}
        <section id="about" className="border-t border-[#e5dfd3] bg-[#f4efe6]/60">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-10 items-start">
              <div className="lg:col-span-5 space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#9a7420]">
                  The {settings.shopName} Standard
                </p>
                <h2 className="font-display text-3xl sm:text-4xl lg:text-5xl font-medium text-[#121110] text-balance leading-[1.08]">
                  Crafted elegance, delivered straight to your door.
                </h2>
              </div>
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-8 pt-1">
                <div className="space-y-2 border-t border-[#c9a24b]/60 pt-4">
                  <Sparkles className="w-5 h-5 text-[#9a7420]" strokeWidth={1.6} />
                  <h3 className="font-display text-xl font-semibold text-[#121110]">
                    Inspected Finish
                  </h3>
                  <p className="text-sm text-neutral-600 leading-relaxed">
                    Every silhouette is checked for balanced stitching, brushed gold clasps, and everyday poise before dispatch.
                  </p>
                </div>
                <div className="space-y-2 border-t border-[#c9a24b]/60 pt-4">
                  <Truck className="w-5 h-5 text-[#9a7420]" strokeWidth={1.6} />
                  <h3 className="font-display text-xl font-semibold text-[#121110]">
                    Tracked Island-wide
                  </h3>
                  <p className="text-sm text-neutral-600 leading-relaxed">
                    24–48 hour courier dispatch covering all 25 districts with live waybill tracking right from this page.
                  </p>
                </div>
                <div className="space-y-2 border-t border-[#c9a24b]/60 pt-4">
                  <ShieldCheck className="w-5 h-5 text-[#9a7420]" strokeWidth={1.6} />
                  <h3 className="font-display text-xl font-semibold text-[#121110]">
                    Cash on Delivery
                  </h3>
                  <p className="text-sm text-neutral-600 leading-relaxed">
                    Order directly or via our copyable WhatsApp form without entering card details. Pay only upon arrival.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* TikTok Showcase */}
        <TikTokShowcaseSection
          shopName={settings.shopName}
          tiktokUrl={settings.tiktokUrl}
          tiktokVideos={settings.tiktokVideos}
        />

        {/* Order Status Lookup */}
        <OrderTrackerSection />
      </main>

      {/* Section 4: Contact & Footer */}
      <footer
        id="contact"
        className="relative bg-gradient-to-b from-[#171513] via-[#121110] to-[#0d0c0b] text-neutral-200 border-t border-[#c9a24b]/35"
      >
        <div className="max-w-7xl mx-auto px-5 sm:px-8 pt-14 sm:pt-16 pb-12 sm:pb-14">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8">
            {/* Brand Signature */}
            <div className="md:col-span-2 lg:col-span-4 space-y-5">
              <a href="#top" className="inline-flex items-center gap-3.5 group">
                <div className="w-12 h-12 rounded-xl bg-[#faf8f5] border border-[#c9a24b]/40 overflow-hidden shrink-0 transition-transform duration-300 group-hover:scale-[1.03]">
                  <img
                    src={BRAND_LOGO}
                    alt={`${settings.shopName} logo`}
                    className="w-full h-full object-cover scale-105"
                  />
                </div>
                <div className="min-w-0">
                  <p className="font-display text-3xl leading-none text-white tracking-wide">
                    {settings.shopName}
                  </p>
                  <p className="text-[11px] tracking-[0.18em] text-[#d4b263] mt-1.5 uppercase">
                    Sri Lanka
                  </p>
                </div>
              </a>

              <p className="text-sm text-neutral-300/80 max-w-xs leading-relaxed">
                Curated handbags, structured backpacks, and refined wallets delivered island-wide across Sri Lanka.
              </p>

              <div className="pt-1">
                <PWAInstallButton variant="footer" label="Install MS Glowing App" />
              </div>
            </div>

            {/* Explore */}
            <div className="lg:col-span-2 space-y-4">
              <h3 className="font-sans text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d4b263]">
                Explore
              </h3>
              <nav aria-label="Footer navigation" className="flex flex-col gap-2.5 text-sm">
                <a
                  href="#collection"
                  className="text-neutral-300 hover:text-white transition-colors w-fit"
                >
                  Signature Collection
                </a>
                <a
                  href="#track"
                  className="text-neutral-300 hover:text-white transition-colors w-fit"
                >
                  Track Order
                </a>
                <a
                  href="#about"
                  className="text-neutral-300 hover:text-white transition-colors w-fit"
                >
                  Atelier Standard
                </a>
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="text-left text-neutral-400 hover:text-[#d4b263] transition-colors w-fit cursor-pointer"
                >
                  Staff Portal
                </button>
              </nav>
            </div>

            {/* Delivery & Care */}
            <div className="lg:col-span-3 space-y-4">
              <h3 className="font-sans text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d4b263]">
                Delivery &amp; Care
              </h3>
              <ul className="space-y-3.5 text-sm">
                <li className="flex items-start gap-3">
                  <Truck className="w-4 h-4 text-[#d4b263] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="text-neutral-100 font-medium leading-snug">
                      Island-wide delivery
                    </p>
                    <p className="text-xs text-neutral-400 mt-0.5 leading-relaxed">
                      {settings.defaultDeliveryFee > 0
                        ? `Tracked courier dispatch · ${formatRs(settings.defaultDeliveryFee)} standard rate`
                        : 'Tracked courier dispatch across all districts'}
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <ShieldCheck className="w-4 h-4 text-[#d4b263] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="text-neutral-100 font-medium leading-snug">
                      Cash on delivery
                    </p>
                    <p className="text-xs text-neutral-400 mt-0.5 leading-relaxed">
                      Pay conveniently when your order arrives
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <Sparkles className="w-4 h-4 text-[#d4b263] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="text-neutral-100 font-medium leading-snug">
                      Inspected before dispatch
                    </p>
                    <p className="text-xs text-neutral-400 mt-0.5 leading-relaxed">
                      Every bag checked and packed with care
                    </p>
                  </div>
                </li>
              </ul>
            </div>

            {/* Concierge / Social */}
            <div className="lg:col-span-3 space-y-4">
              <h3 className="font-sans text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d4b263]">
                Concierge
              </h3>
              <div className="space-y-2.5">
                <a
                  href={buildWhatsAppUrl(
                    settings.whatsappNumber,
                    `Hi ${settings.shopName}! I would like to know more about your bag collection.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-white/[0.03] border border-white/10 hover:border-[#d4b263]/50 hover:bg-white/[0.06] transition-colors group"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <WhatsAppIcon className="w-4 h-4 text-[#d4b263] shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-neutral-100 leading-tight">
                        WhatsApp Support
                      </span>
                      <span className="block font-mono text-[11px] text-neutral-400 tabular-nums mt-0.5 truncate">
                        {formatDisplayPhone(settings.whatsappNumber)}
                      </span>
                    </span>
                  </span>
                  <ArrowUpRight className="w-4 h-4 text-neutral-500 group-hover:text-[#d4b263] transition-colors shrink-0" />
                </a>

                {safeUrl(settings.facebookUrl) && (
                  <a
                    href={safeUrl(settings.facebookUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-white/[0.03] border border-white/10 hover:border-[#d4b263]/50 hover:bg-white/[0.06] transition-colors group"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <FacebookIcon className="w-4 h-4 text-[#d4b263] shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium text-neutral-100 leading-tight">
                          Facebook Page
                        </span>
                        <span className="block text-[11px] text-neutral-400 mt-0.5 truncate">
                          {settings.shopName}
                        </span>
                      </span>
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-neutral-500 group-hover:text-[#d4b263] transition-colors shrink-0" />
                  </a>
                )}

                {sanitizeTikTokUrl(settings.tiktokUrl || '') && (
                  <a
                    href={sanitizeTikTokUrl(settings.tiktokUrl || '')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-white/[0.03] border border-white/10 hover:border-[#d4b263]/50 hover:bg-white/[0.06] transition-colors group"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <TikTokIcon className="w-4 h-4 text-[#d4b263] shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium text-neutral-100 leading-tight">
                          TikTok
                        </span>
                        <span className="block text-[11px] text-neutral-400 mt-0.5 truncate">
                          {extractTikTokHandle(settings.tiktokUrl || '') || '@msglowing07'}
                        </span>
                      </span>
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-neutral-500 group-hover:text-[#d4b263] transition-colors shrink-0" />
                  </a>
                )}
              </div>
              <p className="text-xs text-neutral-400 leading-relaxed pt-0.5">
                Questions about colours, sizing, or delivery? Message us anytime on WhatsApp.
              </p>
            </div>
          </div>
        </div>

        <div className="border-t border-white/10 bg-[#0b0a09]">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 pt-6 pb-[max(6rem,calc(env(safe-area-inset-bottom)+4.75rem))] sm:pb-20 flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-xs text-neutral-400 tracking-wide text-center md:text-left">
              © {new Date().getFullYear()} <span className="text-neutral-200 font-medium">{settings.shopName}</span>. All rights reserved.
            </p>

            <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3 text-xs">
              <span className="text-neutral-400 whitespace-nowrap">
                Crafted by{' '}
                <strong className="font-medium text-neutral-200">{DEVELOPER_NAME}</strong>
              </span>
              <span className="hidden sm:inline-block h-3.5 w-px bg-white/15" aria-hidden="true" />
              <a
                href={buildWhatsAppUrl(
                  DEVELOPER_PHONE_RAW,
                  `Hi ${DEVELOPER_NAME}, I saw your contact on the ${settings.shopName} website.`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.04] border border-white/10 hover:border-[#d4b263]/55 hover:bg-[#d4b263]/10 text-neutral-200 hover:text-[#ebd08a] transition-colors whitespace-nowrap"
              >
                <WhatsAppIcon className="w-3 h-3 text-[#d4b263] shrink-0" />
                <span className="font-mono text-[11px] tracking-wide tabular-nums">
                  {DEVELOPER_PHONE_DISPLAY}
                </span>
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Floating Quick-Access WhatsApp Button (Right Side) */}
      <a
        href={buildWhatsAppUrl(
          settings.whatsappNumber,
          `Hi ${settings.shopName}! I would like to inquire about your bags.`
        )}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Chat with ${settings.shopName} on WhatsApp`}
        title="Chat on WhatsApp"
        className="fixed right-4 sm:right-6 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-40 group flex items-center gap-2 bg-[#25D366] hover:bg-[#1ebe5d] text-white rounded-full p-3.5 sm:pl-4 sm:pr-5 shadow-xl shadow-black/25 hover:scale-105 active:scale-95 transition-all"
      >
        <WhatsAppIcon className="w-6 h-6 shrink-0" />
        <span className="hidden sm:inline text-sm font-semibold tracking-tight whitespace-nowrap">
          WhatsApp
        </span>
      </a>

      <ProductModal
        product={selectedProduct}
        initialColor={selectedInitialColor}
        shopName={settings.shopName}
        whatsappNumber={settings.whatsappNumber}
        deliveryFee={settings.defaultDeliveryFee}
        onClose={() => {
          setSelectedProduct(null);
          setSelectedInitialColor('');
        }}
        onAddToCart={addToCart}
        onNotify={onNotify}
      />

      <CartDrawer
        open={cartOpen}
        cart={cart}
        settings={settings}
        onClose={() => setCartOpen(false)}
        onUpdateQty={updateQty}
        onRemoveItem={removeItem}
        onClearCart={() => setCart([])}
        onNotify={onNotify}
      />
    </div>
  );
}
