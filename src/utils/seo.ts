import { Product, StorefrontSettings } from '../types';
import { getEffectivePrice, safeUrl } from './formatters';

export const SITE_ORIGIN = 'https://msglowing.com';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/pwa-512x512.png`;
export const DEFAULT_TITLE = 'MS Glowing – Handbags, Backpacks & Wallets Sri Lanka';
export const DEFAULT_DESCRIPTION =
  'Shop premium handbags, backpacks, wallets, and travel bags at MS Glowing Sri Lanka. Cash on Delivery available with fast 24–48h island-wide delivery.';

function getBaseOrigin(): string {
  if (typeof window === 'undefined') return SITE_ORIGIN;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') {
    return window.location.origin;
  }
  return SITE_ORIGIN;
}

export function buildProductUrl(product: Product, color?: string): string {
  const slug = (product.slug || product.id || '').trim();
  const params = new URLSearchParams();
  if (slug) params.set('product', slug);
  if (color && color.trim()) params.set('color', color.trim());
  const base = `${getBaseOrigin()}/`;
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function toAbsoluteImageUrl(raw: string | undefined): string {
  const clean = safeUrl(raw || '');
  if (!clean) return DEFAULT_OG_IMAGE;
  if (/^https?:\/\//i.test(clean)) return clean;
  const normalized = clean.replace(/^\.\//, '').replace(/^\/+/, '');
  return `${SITE_ORIGIN}/${normalized}`;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let tag = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function upsertCanonical(url: string): void {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

export function syncPageMeta(options: {
  title: string;
  description: string;
  url: string;
  image?: string;
  type?: 'website' | 'product';
}): void {
  if (typeof document === 'undefined') return;
  const img = toAbsoluteImageUrl(options.image);
  const desc = options.description.trim().slice(0, 160);
  document.title = options.title;
  upsertCanonical(options.url);
  upsertMeta('name', 'description', desc);
  upsertMeta('property', 'og:type', options.type || 'website');
  upsertMeta('property', 'og:title', options.title);
  upsertMeta('property', 'og:description', desc);
  upsertMeta('property', 'og:url', options.url);
  upsertMeta('property', 'og:image', img);
  upsertMeta('name', 'twitter:title', options.title);
  upsertMeta('name', 'twitter:description', desc);
  upsertMeta('name', 'twitter:image', img);
}

export function setJsonLdScript(id: string, data: Record<string, unknown> | null): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(id);
  if (!data) {
    existing?.remove();
    return;
  }
  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = id;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

export function getOfferValidUntil(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export function buildProductSchema(
  product: Product,
  settings: StorefrontSettings
): Record<string, unknown> {
  const images = [
    ...(product.images || []),
    ...(product.colorVariants || []).map((v) => v.image || ''),
  ]
    .filter(Boolean)
    .map(toAbsoluteImageUrl);
  const uniqueImages = Array.from(new Set(images));
  const priceNow = getEffectivePrice(product);
  const url = buildProductUrl(product);

  return {
    '@type': 'Product',
    name: product.name,
    description:
      product.description?.trim() ||
      `${product.name} — ${product.category} available at ${settings.shopName} Sri Lanka with Cash on Delivery.`,
    category: product.category,
    sku: product.sku || product.id,
    brand: {
      '@type': 'Brand',
      name: settings.shopName,
    },
    ...(product.material ? { material: product.material } : {}),
    ...(product.colors ? { color: product.colors } : {}),
    ...(uniqueImages.length > 0 ? { image: uniqueImages } : {}),
    url,
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'LKR',
      price: priceNow,
      priceValidUntil: getOfferValidUntil(),
      itemCondition: 'https://schema.org/NewCondition',
      availability:
        product.stock > 0
          ? 'https://schema.org/InStock'
          : 'https://schema.org/OutOfStock',
      seller: {
        '@type': 'Organization',
        name: settings.shopName,
      },
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: {
          '@type': 'MonetaryAmount',
          value: settings.defaultDeliveryFee || 0,
          currency: 'LKR',
        },
        shippingDestination: {
          '@type': 'DefinedRegion',
          addressCountry: 'LK',
        },
        deliveryTime: {
          '@type': 'ShippingDeliveryTime',
          handlingTime: {
            '@type': 'QuantitativeValue',
            minValue: 0,
            maxValue: 1,
            unitCode: 'DAY',
          },
          transitTime: {
            '@type': 'QuantitativeValue',
            minValue: 1,
            maxValue: 3,
            unitCode: 'DAY',
          },
        },
      },
    },
  };
}

export function buildItemListJsonLd(
  products: Product[],
  settings: StorefrontSettings
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `${settings.shopName} Handbags, Backpacks & Wallets Collection`,
    url: `${SITE_ORIGIN}/`,
    numberOfItems: Math.min(products.length, 40),
    itemListElement: products.slice(0, 40).map((product, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      url: buildProductUrl(product),
      item: buildProductSchema(product, settings),
    })),
  };
}

export function getDiscountPercent(product: Product): number {
  const effective = getEffectivePrice(product);
  if (product.price <= 0 || effective >= product.price) return 0;
  return Math.round(((product.price - effective) / product.price) * 100);
}
