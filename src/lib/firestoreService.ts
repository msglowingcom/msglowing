import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  ActivityLog,
  BillingSettings,
  Courier,
  Customer,
  DEFAULT_BILLING_SETTINGS,
  DEFAULT_OPERATIONS_SETTINGS,
  DEFAULT_STOREFRONT_SETTINGS,
  OperationsSettings,
  Order,
  OrderLineItem,
  OrderStatus,
  OrderTracking,
  Product,
  ProductColorVariant,
  StaffRole,
  StaffRoleType,
  StorefrontSettings,
  WaybillRange,
} from '../types';
import {
  buildItemsSummary,
  emailToKey,
  generateCustomerOrderNumber,
  normalizeSriLankaPhone,
  normalizeStoredUrl,
  phoneToKey,
  slugify,
} from '../utils/formatters';
import { normalizeTikTokVideoList, sanitizeTikTokUrl } from '../utils/tiktok';

export const STARTER_PRODUCTS = [
  {
    name: 'Noir Structured Tote',
    category: 'Handbags',
    description:
      'A sleek structured everyday tote crafted from smooth matte vegan leather with brushed gold clasp hardware. Designed with generous interior structure for office, brunch, and weekend carry.',
    sku: 'MSG-HB-101',
    material: 'Matte pebbled vegan leather, suede-feel lining',
    dimensions: '34 cm (W) × 26 cm (H) × 13 cm (D)',
    strapType: 'Reinforced top handles + detachable shoulder strap',
    colors: 'Obsidian Black, Espresso',
    capacity: 'Fits 13" laptop, wallet, phone, cosmetics pouch',
    price: 5900,
    offerPrice: 4950,
    cost: 2900,
    stock: 14,
    lowStockThreshold: 3,
    images: [
      '/src/assets/images/photo_tote_detail_1798095240894.jpg',
      '/src/assets/images/bag_tote_noir_1798092989894.jpg',
    ],
    active: true,
    featured: true,
  },
  {
    name: 'Cognac Saddle Crossbody',
    category: 'Handbags',
    description:
      'Timeless cognac crossbody shoulder bag finished with fine tonal stitching, adjustable buckle strap, and antique brass hardware. Lightweight and versatile for casual or evening wear.',
    sku: 'MSG-HB-102',
    material: 'Soft full-grain vegan leather, antique brass hardware',
    dimensions: '25 cm (W) × 19 cm (H) × 9 cm (D)',
    strapType: 'Adjustable crossbody leather strap (drop 52–60 cm)',
    colors: 'Cognac Brown, Saddle Tan',
    capacity: 'Fits long wallet, smartphone, keys, sunglasses',
    price: 4400,
    offerPrice: 0,
    cost: 2200,
    stock: 18,
    lowStockThreshold: 4,
    images: [
      '/src/assets/images/photo_crossbody_detail_1798095241608.jpg',
      '/src/assets/images/bag_crossbody_cognac_1798092987506.jpg',
    ],
    active: true,
    featured: true,
  },
  {
    name: 'Charcoal Urban Backpack',
    category: 'Backpacks',
    description:
      'Minimalist textured commuter backpack featuring matte gold zippers, front quick-access zip pocket, padded shoulder straps, and structured interior compartments.',
    sku: 'MSG-BP-201',
    material: 'Water-resistant pebbled vegan leather, brass zippers',
    dimensions: '28 cm (W) × 39 cm (H) × 13 cm (D)',
    strapType: 'Padded adjustable shoulder straps + top grab handle',
    colors: 'Matte Charcoal, Onyx Black',
    capacity: 'Fits 14" laptop, notebook, water bottle, umbrella',
    price: 6800,
    offerPrice: 5900,
    cost: 3400,
    stock: 10,
    lowStockThreshold: 3,
    images: [
      '/src/assets/images/photo_backpack_detail_1798095240790.jpg',
      '/src/assets/images/bag_backpack_charcoal_1798092990169.jpg',
    ],
    active: true,
    featured: true,
  },
  {
    name: 'Taupe Slim Clutch Wallet',
    category: 'Wallets',
    description:
      'Refined warm taupe bi-fold clutch wallet with soft pebbled grain, matte gold clasp, multiple card slots, and secure zip coin divider.',
    sku: 'MSG-WL-301',
    material: 'Pebbled vegan leather, brushed gold snap clasp',
    dimensions: '19.5 cm (W) × 10 cm (H) × 3 cm (D)',
    strapType: 'Handheld clutch silhouette',
    colors: 'Warm Taupe, Champagne Sand',
    capacity: '10 card slots, 2 note pockets, zip coin compartment',
    price: 2600,
    offerPrice: 2150,
    cost: 1100,
    stock: 22,
    lowStockThreshold: 5,
    images: [
      '/src/assets/images/photo_wallet_detail_1798095241233.jpg',
      '/src/assets/images/bag_wallet_taupe_1798092989935.jpg',
    ],
    active: true,
    featured: true,
  },
];

// ---------- Storefront (Public) ----------
export async function fetchActiveProducts(): Promise<Product[]> {
  try {
    const q = query(
      collection(db, 'products'),
      where('active', '==', true),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'products');
  }
}

export async function fetchAllProducts(): Promise<Product[]> {
  try {
    const q = query(collection(db, 'products'), orderBy('name'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'products');
  }
}

export async function fetchProductCosts(): Promise<Record<string, number>> {
  try {
    const q = query(collection(db, 'productCosts'), limit(200));
    const snap = await getDocs(q);
    const map: Record<string, number> = {};
    snap.docs.forEach((d) => {
      const data = d.data() as { cost?: number };
      map[d.id] = Number(data.cost) || 0;
    });
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'productCosts');
  }
}

export async function fetchStorefrontSettings(): Promise<StorefrontSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'storefront'));
    if (snap.exists()) {
      return { ...DEFAULT_STOREFRONT_SETTINGS, ...(snap.data() as Partial<StorefrontSettings>) };
    }
    return DEFAULT_STOREFRONT_SETTINGS;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/storefront');
  }
}

export async function fetchOperationsSettings(): Promise<OperationsSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'operations'));
    if (snap.exists()) {
      return { ...DEFAULT_OPERATIONS_SETTINGS, ...(snap.data() as Partial<OperationsSettings>) };
    }
    return DEFAULT_OPERATIONS_SETTINGS;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/operations');
  }
}

export async function fetchBillingSettings(): Promise<BillingSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'billing'));
    if (snap.exists()) {
      return { ...DEFAULT_BILLING_SETTINGS, ...(snap.data() as Partial<BillingSettings>) };
    }
    return DEFAULT_BILLING_SETTINGS;
  } catch {
    return DEFAULT_BILLING_SETTINGS;
  }
}

export async function fetchOrderTracking(orderNumber: string): Promise<OrderTracking | null> {
  const cleanId = orderNumber.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleanId) return null;
  try {
    const snap = await getDoc(doc(db, 'orderTracking', cleanId));
    if (!snap.exists()) return null;
    return snap.data() as OrderTracking;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `orderTracking/${cleanId}`);
  }
}

// ---------- Public Customer Order Placement ----------
export interface CustomerOrderInput {
  receiverName: string;
  receiverPhone: string;
  deliveryAddress: string;
  district: string;
  city: string;
  postalCode: string;
  notes: string;
  items: OrderLineItem[];
  deliveryFee: number;
}

export async function placeCustomerOrder(input: CustomerOrderInput): Promise<string> {
  const orderNumber = generateCustomerOrderNumber();
  const normalizedPhone = normalizeSriLankaPhone(input.receiverPhone);
  const cleanItems: OrderLineItem[] = input.items.slice(0, 25).map((item) => ({
    productId: (item.productId || '').slice(0, 128),
    name: item.name.trim().slice(0, 120),
    qty: Math.max(1, Math.min(999, Math.floor(Number(item.qty) || 1))),
    unitPrice: Math.max(0, Number(item.unitPrice) || 0),
    unitCost: 0,
  }));

  const totalQty = cleanItems.reduce((sum, i) => sum + i.qty, 0);
  const subtotal = cleanItems.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
  const courierCharge = Math.max(0, Number(input.deliveryFee) || 0);
  const codAmount = subtotal + courierCharge;
  const description = buildItemsSummary(cleanItems);

  const batch = writeBatch(db);
  const orderRef = doc(collection(db, 'orders'));
  const trackingRef = doc(db, 'orderTracking', orderNumber);

  batch.set(orderRef, {
    orderNumber,
    waybillId: '',
    receiverName: input.receiverName.trim().slice(0, 120),
    receiverPhone: normalizedPhone.slice(0, 20),
    deliveryAddress: input.deliveryAddress.trim().slice(0, 400),
    district: input.district.trim().slice(0, 60),
    city: input.city.trim().slice(0, 80),
    postalCode: input.postalCode.trim().slice(0, 20),
    notes: input.notes.trim().slice(0, 500),
    items: cleanItems,
    description,
    totalQty,
    subtotal,
    courier: '',
    courierCharge,
    extraCharge: 0,
    codAmount,
    totalCost: 0,
    status: 'customer_order',
    source: 'customer',
    stockDeducted: false,
    codReceived: false,
    createdBy: 'public',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(trackingRef, {
    orderNumber,
    status: 'customer_order',
    itemSummary: description.slice(0, 200),
    totalQty,
    courier: '',
    waybillId: '',
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return orderNumber;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'orders');
  }
}

// ---------- Activity Logging ----------
export async function logActivity(action: string, details: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await addDoc(collection(db, 'activityLogs'), {
      actorEmail: (user.email || 'unknown').slice(0, 160),
      actorUid: user.uid,
      action: action.slice(0, 80),
      details: details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Activity log skipped:', error);
  }
}

// ---------- Products CRUD (Admin) ----------
export interface SaveProductInput {
  id?: string;
  name: string;
  category: string;
  description: string;
  sku: string;
  material?: string;
  dimensions?: string;
  strapType?: string;
  colors?: string;
  colorVariants?: ProductColorVariant[];
  capacity?: string;
  price: number;
  offerPrice: number;
  cost: number;
  stock: number;
  lowStockThreshold: number;
  images: string[];
  active: boolean;
  featured: boolean;
}

export async function saveProduct(input: SaveProductInput): Promise<string> {
  const cleanImages = input.images
    .map((u) => normalizeStoredUrl(u))
    .filter(Boolean)
    .slice(0, 3);

  const cleanVariants: ProductColorVariant[] = (input.colorVariants || [])
    .map((v) => {
      const color = (v.color || '').trim().slice(0, 40);
      if (!color) return null;
      const image = v.image ? normalizeStoredUrl(v.image) : '';
      const hasStock = typeof v.stock === 'number' && Number.isFinite(v.stock);
      const variant: ProductColorVariant = {
        color,
        image,
        ...(hasStock ? { stock: Math.max(0, Math.min(100000, Math.floor(v.stock as number))) } : {}),
      };
      return variant;
    })
    .filter((v): v is ProductColorVariant => v !== null)
    .slice(0, 12);

  const hasVariantStock = cleanVariants.some((v) => typeof v.stock === 'number');
  const effectiveStock = hasVariantStock
    ? cleanVariants.reduce((sum, v) => sum + (typeof v.stock === 'number' ? v.stock : 0), 0)
    : Math.max(0, Math.floor(Number(input.stock) || 0));

  const effectiveColors =
    cleanVariants.length > 0
      ? cleanVariants.map((v) => v.color).join(', ').slice(0, 160)
      : (input.colors || '').trim().slice(0, 160);

  const productData = {
    name: input.name.trim().slice(0, 120),
    slug: slugify(input.name),
    category: input.category.trim().slice(0, 60) || 'Handbags',
    description: input.description.trim().slice(0, 1500),
    sku: input.sku.trim().slice(0, 40),
    material: (input.material || '').trim().slice(0, 120),
    dimensions: (input.dimensions || '').trim().slice(0, 120),
    strapType: (input.strapType || '').trim().slice(0, 120),
    colors: effectiveColors,
    colorVariants: cleanVariants,
    capacity: (input.capacity || '').trim().slice(0, 160),
    price: Math.max(0, Number(input.price) || 0),
    offerPrice: Math.max(0, Number(input.offerPrice) || 0),
    stock: effectiveStock,
    lowStockThreshold: Math.max(0, Math.floor(Number(input.lowStockThreshold) || 3)),
    images: cleanImages,
    active: Boolean(input.active),
    featured: Boolean(input.featured),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    const ref = input.id ? doc(db, 'products', input.id) : doc(collection(db, 'products'));
    if (input.id) {
      batch.update(ref, productData);
    } else {
      batch.set(ref, { ...productData, createdAt: serverTimestamp() });
    }
    const costRef = doc(db, 'productCosts', ref.id);
    batch.set(costRef, {
      cost: Math.max(0, Number(input.cost) || 0),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logActivity(input.id ? 'product_update' : 'product_create', productData.name);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products');
  }
}

export async function deleteProduct(productId: string, name: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'products', productId));
    batch.delete(doc(db, 'productCosts', productId));
    await batch.commit();
    await logActivity('product_delete', name);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

export async function bulkUpdateStock(updates: Record<string, number>): Promise<void> {
  const entries = Object.entries(updates);
  if (!entries.length) return;
  try {
    const batch = writeBatch(db);
    for (const [productId, stock] of entries) {
      batch.update(doc(db, 'products', productId), {
        stock: Math.max(0, Math.floor(Number(stock) || 0)),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await logActivity('stock_bulk_update', `Updated ${entries.length} product(s)`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'products');
  }
}

export async function seedStarterCatalog(): Promise<number> {
  try {
    const existing = await getDocs(query(collection(db, 'products'), limit(1)));
    if (!existing.empty) return 0;

    const batch = writeBatch(db);
    for (const item of STARTER_PRODUCTS) {
      const ref = doc(collection(db, 'products'));
      const costRef = doc(db, 'productCosts', ref.id);
      batch.set(ref, {
        name: item.name,
        slug: slugify(item.name),
        category: item.category,
        description: item.description,
        sku: item.sku,
        material: item.material,
        dimensions: item.dimensions,
        strapType: item.strapType,
        colors: item.colors,
        capacity: item.capacity,
        price: item.price,
        offerPrice: item.offerPrice,
        stock: item.stock,
        lowStockThreshold: item.lowStockThreshold,
        images: item.images,
        active: item.active,
        featured: item.featured,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(costRef, {
        cost: item.cost,
        updatedAt: serverTimestamp(),
      });
    }
    // Also seed storefront & operations defaults if missing
    batch.set(
      doc(db, 'settings', 'storefront'),
      { ...DEFAULT_STOREFRONT_SETTINGS, updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(db, 'settings', 'operations'),
      { ...DEFAULT_OPERATIONS_SETTINGS, updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(db, 'counters', 'orderNumber'),
      { next: 1001, updatedAt: serverTimestamp() },
      { merge: true }
    );
    await batch.commit();
    await logActivity('catalog_seed', `Loaded ${STARTER_PRODUCTS.length} starter bags`);
    return STARTER_PRODUCTS.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products');
  }
}

// ---------- Admin Orders (Atomic Transactions) ----------
export interface AdminOrderInput {
  orderNumber?: string;
  waybillId: string;
  receiverName: string;
  receiverPhone: string;
  deliveryAddress: string;
  district: string;
  city: string;
  postalCode: string;
  notes: string;
  items: OrderLineItem[];
  courier: string;
  courierCharge: number;
  extraCharge: number;
  status: OrderStatus;
  deductStockNow: boolean;
}

export async function createAdminOrder(
  input: AdminOrderInput,
  orderPrefix: string,
  isAdmin: boolean
): Promise<{ id: string; orderNumber: string }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required');

  const normalizedPhone = normalizeSriLankaPhone(input.receiverPhone);
  const cleanItems: OrderLineItem[] = input.items.slice(0, 25).map((i) => ({
    productId: (i.productId || '').slice(0, 128),
    name: i.name.trim().slice(0, 120),
    qty: Math.max(1, Math.min(999, Math.floor(Number(i.qty) || 1))),
    unitPrice: Math.max(0, Number(i.unitPrice) || 0),
    unitCost: isAdmin ? Math.max(0, Number(i.unitCost) || 0) : 0,
  }));

  const totalQty = cleanItems.reduce((s, i) => s + i.qty, 0);
  const subtotal = cleanItems.reduce((s, i) => s + i.unitPrice * i.qty, 0);
  const totalCost = isAdmin ? cleanItems.reduce((s, i) => s + i.unitCost * i.qty, 0) : 0;
  const courierCharge = Math.max(0, Number(input.courierCharge) || 0);
  const extraCharge = Math.max(0, Number(input.extraCharge) || 0);
  const codAmount = subtotal + courierCharge + extraCharge;
  const description = buildItemsSummary(cleanItems);

  try {
    const result = await runTransaction(db, async (tx) => {
      const counterRef = doc(db, 'counters', 'orderNumber');
      const counterSnap = await tx.get(counterRef);
      const currentNext = counterSnap.exists()
        ? Math.max(1, Math.floor(Number((counterSnap.data() as { next?: number }).next) || 1001))
        : 1001;

      const customNum = (input.orderNumber || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      const orderNumber = customNum || `${(orderPrefix || 'MS-').toUpperCase()}${currentNext}`;

      // Read all referenced products before writing (Firestore transaction requirement)
      const productSnaps = new Map<string, number>();
      if (input.deductStockNow) {
        for (const item of cleanItems) {
          if (!item.productId || productSnaps.has(item.productId)) continue;
          const pSnap = await tx.get(doc(db, 'products', item.productId));
          if (pSnap.exists()) {
            productSnaps.set(item.productId, Number((pSnap.data() as { stock?: number }).stock) || 0);
          }
        }
      }

      const custRef = doc(db, 'customers', phoneToKey(normalizedPhone));
      const custSnap = await tx.get(custRef);
      const prevCount = custSnap.exists()
        ? Number((custSnap.data() as { orderCount?: number }).orderCount) || 0
        : 0;

      // Writes
      if (!customNum || customNum === `${(orderPrefix || 'MS-').toUpperCase()}${currentNext}`) {
        tx.set(counterRef, { next: currentNext + 1, updatedAt: serverTimestamp() });
      }

      const qtyByProduct = new Map<string, number>();
      if (input.deductStockNow) {
        for (const item of cleanItems) {
          if (!item.productId) continue;
          qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.qty);
        }
        qtyByProduct.forEach((qtyToDeduct, productId) => {
          if (productSnaps.has(productId)) {
            const currentStock = productSnaps.get(productId) || 0;
            tx.update(doc(db, 'products', productId), {
              stock: Math.max(0, currentStock - qtyToDeduct),
              updatedAt: serverTimestamp(),
            });
          }
        });
      }

      const orderRef = doc(collection(db, 'orders'));
      tx.set(orderRef, {
        orderNumber,
        waybillId: input.waybillId.trim().slice(0, 60),
        receiverName: input.receiverName.trim().slice(0, 120),
        receiverPhone: normalizedPhone.slice(0, 20),
        deliveryAddress: input.deliveryAddress.trim().slice(0, 400),
        district: input.district.trim().slice(0, 60),
        city: input.city.trim().slice(0, 80),
        postalCode: input.postalCode.trim().slice(0, 20),
        notes: input.notes.trim().slice(0, 500),
        items: cleanItems,
        description,
        totalQty,
        subtotal,
        courier: input.courier.trim().slice(0, 80),
        courierCharge,
        extraCharge,
        codAmount,
        totalCost,
        status: input.status,
        source: 'admin',
        stockDeducted: input.deductStockNow,
        codReceived: false,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...(input.status === 'ready' ? { readyAt: serverTimestamp() } : {}),
        ...(input.status === 'dispatched' ? { dispatchedAt: serverTimestamp() } : {}),
        ...(input.status === 'completed' ? { completedAt: serverTimestamp() } : {}),
      });

      tx.set(doc(db, 'orderTracking', orderNumber), {
        orderNumber,
        status: input.status,
        itemSummary: description.slice(0, 200),
        totalQty,
        courier: input.courier.trim().slice(0, 80),
        waybillId: input.waybillId.trim().slice(0, 60),
        updatedAt: serverTimestamp(),
      });

      tx.set(custRef, {
        phone: normalizedPhone.slice(0, 20),
        name: input.receiverName.trim().slice(0, 120),
        address: input.deliveryAddress.trim().slice(0, 400),
        district: input.district.trim().slice(0, 60),
        city: input.city.trim().slice(0, 80),
        postalCode: input.postalCode.trim().slice(0, 20),
        orderCount: prevCount + 1,
        updatedAt: serverTimestamp(),
      });

      return { id: orderRef.id, orderNumber };
    });

    await logActivity('order_create', `Order ${result.orderNumber} (${description})`);
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'orders');
  }
}

export async function updateAdminOrder(
  existingOrder: Order,
  input: AdminOrderInput,
  isAdmin: boolean
): Promise<void> {
  const normalizedPhone = normalizeSriLankaPhone(input.receiverPhone);
  const cleanItems: OrderLineItem[] = input.items.slice(0, 25).map((i) => ({
    productId: (i.productId || '').slice(0, 128),
    name: i.name.trim().slice(0, 120),
    qty: Math.max(1, Math.min(999, Math.floor(Number(i.qty) || 1))),
    unitPrice: Math.max(0, Number(i.unitPrice) || 0),
    unitCost: isAdmin ? Math.max(0, Number(i.unitCost) || 0) : 0,
  }));

  const totalQty = cleanItems.reduce((s, i) => s + i.qty, 0);
  const subtotal = cleanItems.reduce((s, i) => s + i.unitPrice * i.qty, 0);
  const courierCharge = Math.max(0, Number(input.courierCharge) || 0);
  const extraCharge = Math.max(0, Number(input.extraCharge) || 0);
  const totalCost = isAdmin
    ? cleanItems.reduce((s, i) => s + i.unitCost * i.qty, 0)
    : existingOrder.totalCost;
  const codAmount = subtotal + courierCharge + extraCharge;
  const description = buildItemsSummary(cleanItems);

  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', existingOrder.id);

      // Reconcile stock delta if order already had stock deducted
      if (existingOrder.stockDeducted) {
        const deltaByProduct = new Map<string, number>();
        for (const oldItem of existingOrder.items) {
          if (!oldItem.productId) continue;
          deltaByProduct.set(
            oldItem.productId,
            (deltaByProduct.get(oldItem.productId) || 0) + oldItem.qty
          );
        }
        for (const newItem of cleanItems) {
          if (!newItem.productId) continue;
          deltaByProduct.set(
            newItem.productId,
            (deltaByProduct.get(newItem.productId) || 0) - newItem.qty
          );
        }

        const currentStocks = new Map<string, number>();
        for (const [productId] of deltaByProduct) {
          const pSnap = await tx.get(doc(db, 'products', productId));
          if (pSnap.exists()) {
            currentStocks.set(productId, Number((pSnap.data() as { stock?: number }).stock) || 0);
          }
        }

        deltaByProduct.forEach((delta, productId) => {
          if (delta !== 0 && currentStocks.has(productId)) {
            const nextStock = Math.max(0, (currentStocks.get(productId) || 0) + delta);
            tx.update(doc(db, 'products', productId), {
              stock: nextStock,
              updatedAt: serverTimestamp(),
            });
          }
        });
      }

      const payload: Record<string, unknown> = {
        waybillId: input.waybillId.trim().slice(0, 60),
        receiverName: input.receiverName.trim().slice(0, 120),
        receiverPhone: normalizedPhone.slice(0, 20),
        deliveryAddress: input.deliveryAddress.trim().slice(0, 400),
        district: input.district.trim().slice(0, 60),
        city: input.city.trim().slice(0, 80),
        postalCode: input.postalCode.trim().slice(0, 20),
        notes: input.notes.trim().slice(0, 500),
        items: cleanItems,
        description,
        totalQty,
        subtotal,
        courier: input.courier.trim().slice(0, 80),
        courierCharge,
        extraCharge,
        codAmount,
        status: input.status,
        updatedAt: serverTimestamp(),
      };
      if (isAdmin) {
        payload.totalCost = totalCost;
      }

      tx.update(orderRef, payload);

      tx.set(
        doc(db, 'orderTracking', existingOrder.orderNumber),
        {
          orderNumber: existingOrder.orderNumber,
          status: input.status,
          itemSummary: description.slice(0, 200),
          totalQty,
          courier: input.courier.trim().slice(0, 80),
          waybillId: input.waybillId.trim().slice(0, 60),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    });

    await logActivity('order_update', `Order ${existingOrder.orderNumber}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${existingOrder.id}`);
  }
}

export async function approveCustomerOrder(
  order: Order,
  options: {
    waybillId: string;
    courier: string;
    courierCharge: number;
    extraCharge: number;
    costsByProduct: Record<string, number>;
    isAdmin: boolean;
  }
): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', order.id);
      const qtyByProduct = new Map<string, number>();
      for (const item of order.items) {
        if (!item.productId) continue;
        qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.qty);
      }

      const currentStocks = new Map<string, number>();
      for (const [productId] of qtyByProduct) {
        const pSnap = await tx.get(doc(db, 'products', productId));
        if (pSnap.exists()) {
          currentStocks.set(productId, Number((pSnap.data() as { stock?: number }).stock) || 0);
        }
      }

      const custRef = doc(db, 'customers', phoneToKey(order.receiverPhone));
      const custSnap = await tx.get(custRef);
      const prevCount = custSnap.exists()
        ? Number((custSnap.data() as { orderCount?: number }).orderCount) || 0
        : 0;

      // Deduct stock atomically for every item
      if (!order.stockDeducted) {
        qtyByProduct.forEach((qty, productId) => {
          if (currentStocks.has(productId)) {
            tx.update(doc(db, 'products', productId), {
              stock: Math.max(0, (currentStocks.get(productId) || 0) - qty),
              updatedAt: serverTimestamp(),
            });
          }
        });
      }

      const updatedItems: OrderLineItem[] = order.items.map((item) => ({
        ...item,
        unitCost: options.isAdmin
          ? Number(options.costsByProduct[item.productId] ?? item.unitCost ?? 0)
          : item.unitCost,
      }));
      const totalCost = options.isAdmin
        ? updatedItems.reduce((s, i) => s + i.unitCost * i.qty, 0)
        : order.totalCost;
      const courierCharge = Math.max(0, Number(options.courierCharge) || 0);
      const extraCharge = Math.max(0, Number(options.extraCharge) || 0);
      const codAmount = order.subtotal + courierCharge + extraCharge;

      const updateData: Record<string, unknown> = {
        status: 'pending',
        stockDeducted: true,
        waybillId: options.waybillId.trim().slice(0, 60),
        courier: options.courier.trim().slice(0, 80),
        courierCharge,
        extraCharge,
        codAmount,
        items: updatedItems,
        updatedAt: serverTimestamp(),
      };
      if (options.isAdmin) {
        updateData.totalCost = totalCost;
      }

      tx.update(orderRef, updateData);

      tx.set(doc(db, 'orderTracking', order.orderNumber), {
        orderNumber: order.orderNumber,
        status: 'pending',
        itemSummary: order.description.slice(0, 200),
        totalQty: order.totalQty,
        courier: options.courier.trim().slice(0, 80),
        waybillId: options.waybillId.trim().slice(0, 60),
        updatedAt: serverTimestamp(),
      });

      tx.set(custRef, {
        phone: normalizeSriLankaPhone(order.receiverPhone).slice(0, 20),
        name: order.receiverName.slice(0, 120),
        address: order.deliveryAddress.slice(0, 400),
        district: order.district.slice(0, 60),
        city: order.city.slice(0, 80),
        postalCode: order.postalCode.slice(0, 20),
        orderCount: prevCount + 1,
        updatedAt: serverTimestamp(),
      });
    });

    await logActivity(
      'order_approve',
      `Approved ${order.orderNumber}${options.waybillId ? ` · WB ${options.waybillId}` : ''}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
  }
}

export async function transitionOrderStatus(order: Order, nextStatus: OrderStatus): Promise<void> {
  const activeStatuses: OrderStatus[] = ['pending', 'ready', 'dispatched', 'completed'];
  const returnStatuses: OrderStatus[] = ['returned', 'cancelled'];
  const shouldRestoreStock =
    order.stockDeducted &&
    activeStatuses.includes(order.status) &&
    returnStatuses.includes(nextStatus);
  const shouldDeductStock =
    !order.stockDeducted &&
    (order.status === 'customer_order' || returnStatuses.includes(order.status)) &&
    activeStatuses.includes(nextStatus);

  try {
    await runTransaction(db, async (tx) => {
      const qtyByProduct = new Map<string, number>();
      if (shouldRestoreStock || shouldDeductStock) {
        for (const item of order.items) {
          if (!item.productId) continue;
          qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.qty);
        }
      }

      const currentStocks = new Map<string, number>();
      for (const [productId] of qtyByProduct) {
        const pSnap = await tx.get(doc(db, 'products', productId));
        if (pSnap.exists()) {
          currentStocks.set(productId, Number((pSnap.data() as { stock?: number }).stock) || 0);
        }
      }

      qtyByProduct.forEach((qty, productId) => {
        if (currentStocks.has(productId)) {
          const cur = currentStocks.get(productId) || 0;
          const nextStock = shouldRestoreStock ? cur + qty : Math.max(0, cur - qty);
          tx.update(doc(db, 'products', productId), {
            stock: nextStock,
            updatedAt: serverTimestamp(),
          });
        }
      });

      const updateFields: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (shouldRestoreStock) updateFields.stockDeducted = false;
      if (shouldDeductStock) updateFields.stockDeducted = true;
      if (nextStatus === 'ready' && !order.readyAt) updateFields.readyAt = serverTimestamp();
      if (nextStatus === 'dispatched' && !order.dispatchedAt)
        updateFields.dispatchedAt = serverTimestamp();
      if (nextStatus === 'completed' && !order.completedAt)
        updateFields.completedAt = serverTimestamp();

      tx.update(doc(db, 'orders', order.id), updateFields);
      tx.set(doc(db, 'orderTracking', order.orderNumber), {
        orderNumber: order.orderNumber,
        status: nextStatus,
        itemSummary: order.description.slice(0, 200),
        totalQty: order.totalQty,
        courier: order.courier,
        waybillId: order.waybillId,
        updatedAt: serverTimestamp(),
      });
    });

    await logActivity('status_change', `${order.orderNumber}: ${order.status} -> ${nextStatus}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
  }
}

export async function batchSyncKoombiyoDispatch(
  updates: Array<{ order: Order; waybillId: string; courierName?: string }>
): Promise<void> {
  if (!updates.length) return;
  try {
    const batch = writeBatch(db);
    for (const u of updates) {
      const wb = u.waybillId.trim().slice(0, 60);
      const courierName = (u.courierName || 'Koombiyo').trim().slice(0, 80);
      batch.update(doc(db, 'orders', u.order.id), {
        waybillId: wb,
        courier: courierName,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'orderTracking', u.order.orderNumber), {
        orderNumber: u.order.orderNumber,
        status: u.order.status,
        itemSummary: u.order.description.slice(0, 200),
        totalQty: u.order.totalQty,
        courier: courierName,
        waybillId: wb,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await logActivity(
      'koombiyo_sync',
      `Synced ${updates.length} order(s) to Koombiyo (${updates
        .slice(0, 5)
        .map((u) => u.order.orderNumber)
        .join(', ')})`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'orders');
  }
}

export interface BatchReadyAssignment {
  order: Order;
  waybillId: string;
  courier: string;
  courierCharge: number;
  extraCharge: number;
}

export async function batchAssignWaybillAndReady(
  assignments: BatchReadyAssignment[],
  costsByProduct: Record<string, number>,
  isAdmin: boolean
): Promise<void> {
  if (!assignments.length) return;
  try {
    await runTransaction(db, async (tx) => {
      // Collect all product stock reads first
      const qtyByProduct = new Map<string, number>();
      for (const a of assignments) {
        if (a.order.stockDeducted) continue;
        for (const item of a.order.items) {
          if (!item.productId) continue;
          qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.qty);
        }
      }

      const currentStocks = new Map<string, number>();
      for (const [productId] of qtyByProduct) {
        const pSnap = await tx.get(doc(db, 'products', productId));
        if (pSnap.exists()) {
          currentStocks.set(productId, Number((pSnap.data() as { stock?: number }).stock) || 0);
        }
      }

      // Read customer docs for new orders
      const customerCounts = new Map<string, number>();
      for (const a of assignments) {
        if (a.order.status !== 'customer_order') continue;
        const cKey = phoneToKey(a.order.receiverPhone);
        if (!customerCounts.has(cKey)) {
          const cSnap = await tx.get(doc(db, 'customers', cKey));
          customerCounts.set(
            cKey,
            cSnap.exists() ? Number((cSnap.data() as { orderCount?: number }).orderCount) || 0 : 0
          );
        }
      }

      // Apply stock deductions atomically
      qtyByProduct.forEach((qty, productId) => {
        if (currentStocks.has(productId)) {
          tx.update(doc(db, 'products', productId), {
            stock: Math.max(0, (currentStocks.get(productId) || 0) - qty),
            updatedAt: serverTimestamp(),
          });
        }
      });

      // Apply order + tracking + customer writes
      for (const a of assignments) {
        const { order } = a;
        const cleanWb = a.waybillId.trim().slice(0, 60);
        const cleanCourier = a.courier.trim().slice(0, 80);
        const charge = Math.max(0, Number(a.courierCharge) || 0);
        const extra = Math.max(0, Number(a.extraCharge) || 0);
        const codAmount = order.subtotal + charge + extra;

        const updatedItems: OrderLineItem[] = order.items.map((item) => ({
          ...item,
          unitCost:
            isAdmin && !order.stockDeducted
              ? Number(costsByProduct[item.productId] ?? item.unitCost ?? 0)
              : item.unitCost,
        }));
        const totalCost = isAdmin
          ? updatedItems.reduce((s, i) => s + i.unitCost * i.qty, 0)
          : order.totalCost;

        const fields: Record<string, unknown> = {
          waybillId: cleanWb,
          courier: cleanCourier,
          courierCharge: charge,
          extraCharge: extra,
          codAmount,
          items: updatedItems,
          status: 'ready',
          stockDeducted: true,
          readyAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (isAdmin) {
          fields.totalCost = totalCost;
        }

        tx.update(doc(db, 'orders', order.id), fields);
        tx.set(doc(db, 'orderTracking', order.orderNumber), {
          orderNumber: order.orderNumber,
          status: 'ready',
          itemSummary: order.description.slice(0, 200),
          totalQty: order.totalQty,
          courier: cleanCourier,
          waybillId: cleanWb,
          updatedAt: serverTimestamp(),
        });

        if (order.status === 'customer_order') {
          const cKey = phoneToKey(order.receiverPhone);
          const nextCount = (customerCounts.get(cKey) || 0) + 1;
          customerCounts.set(cKey, nextCount);
          tx.set(doc(db, 'customers', cKey), {
            phone: normalizeSriLankaPhone(order.receiverPhone).slice(0, 20),
            name: order.receiverName.slice(0, 120),
            address: order.deliveryAddress.slice(0, 400),
            district: order.district.slice(0, 60),
            city: order.city.slice(0, 80),
            postalCode: order.postalCode.slice(0, 20),
            orderCount: nextCount,
            updatedAt: serverTimestamp(),
          });
        }
      }
    });

    await logActivity(
      'batch_waybill_ready',
      `Assigned waybills and marked ${assignments.length} order(s) Ready`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'orders');
  }
}

export async function bulkTransitionOrders(orders: Order[], nextStatus: OrderStatus): Promise<void> {
  if (!orders.length) return;
  try {
    const chunkSize = 200; // 2 writes per order => max 400 ops (< 500 Firestore batch limit)
    for (let i = 0; i < orders.length; i += chunkSize) {
      const chunk = orders.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const order of chunk) {
        const fields: Record<string, unknown> = {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        };
        if (nextStatus === 'ready' && !order.readyAt) fields.readyAt = serverTimestamp();
        if (nextStatus === 'dispatched' && !order.dispatchedAt)
          fields.dispatchedAt = serverTimestamp();
        if (nextStatus === 'completed' && !order.completedAt)
          fields.completedAt = serverTimestamp();
        batch.update(doc(db, 'orders', order.id), fields);
        batch.set(doc(db, 'orderTracking', order.orderNumber), {
          orderNumber: order.orderNumber,
          status: nextStatus,
          itemSummary: (order.description || '').slice(0, 200),
          totalQty: Math.max(1, Math.floor(Number(order.totalQty) || 1)),
          courier: (order.courier || '').slice(0, 80),
          waybillId: (order.waybillId || '').slice(0, 60),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    await logActivity('bulk_status', `${orders.length} order(s) marked ${nextStatus}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'orders');
  }
}

export async function toggleOrderCodReceived(order: Order, received: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'orders', order.id), {
      codReceived: received,
      ...(received ? { codReceivedAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
    });
    await logActivity('cod_toggle', `${order.orderNumber}: ${received ? 'received' : 'pending'}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
  }
}

export async function deleteOrderPermanently(order: Order): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      if (order.stockDeducted) {
        const qtyByProduct = new Map<string, number>();
        for (const item of order.items) {
          if (!item.productId) continue;
          qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.qty);
        }
        const currentStocks = new Map<string, number>();
        for (const [productId] of qtyByProduct) {
          const pSnap = await tx.get(doc(db, 'products', productId));
          if (pSnap.exists()) {
            currentStocks.set(productId, Number((pSnap.data() as { stock?: number }).stock) || 0);
          }
        }
        qtyByProduct.forEach((qty, productId) => {
          if (currentStocks.has(productId)) {
            tx.update(doc(db, 'products', productId), {
              stock: (currentStocks.get(productId) || 0) + qty,
              updatedAt: serverTimestamp(),
            });
          }
        });
      }
      tx.delete(doc(db, 'orders', order.id));
      tx.delete(doc(db, 'orderTracking', order.orderNumber));
    });
    await logActivity('order_delete', `Deleted ${order.orderNumber}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `orders/${order.id}`);
  }
}

// ---------- Waybill Ranges & Couriers ----------
export async function addWaybillRange(label: string, startCode: string, endCode: string): Promise<void> {
  try {
    await addDoc(collection(db, 'waybillRanges'), {
      label: label.trim().slice(0, 80),
      startCode: startCode.trim().slice(0, 40),
      endCode: endCode.trim().slice(0, 40),
      createdAt: serverTimestamp(),
    });
    await logActivity('waybill_range_add', `${label}: ${startCode} - ${endCode}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'waybillRanges');
  }
}

export async function updateWaybillRange(
  id: string,
  label: string,
  startCode: string,
  endCode: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'waybillRanges', id), {
      label: label.trim().slice(0, 80),
      startCode: startCode.trim().slice(0, 40),
      endCode: endCode.trim().slice(0, 40),
    });
    await logActivity('waybill_range_update', `${label}: ${startCode} - ${endCode}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `waybillRanges/${id}`);
  }
}

export async function deleteWaybillRange(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'waybillRanges', id));
    await logActivity('waybill_range_delete', id);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `waybillRanges/${id}`);
  }
}

export async function addCourier(name: string, phone: string, charge: number): Promise<void> {
  try {
    await addDoc(collection(db, 'couriers'), {
      name: name.trim().slice(0, 80),
      phone: phone.trim().slice(0, 30),
      charge: Math.max(0, Number(charge) || 0),
      createdAt: serverTimestamp(),
    });
    await logActivity('courier_add', name);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'couriers');
  }
}

export async function updateCourier(
  id: string,
  name: string,
  phone: string,
  charge: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'couriers', id), {
      name: name.trim().slice(0, 80),
      phone: phone.trim().slice(0, 30),
      charge: Math.max(0, Number(charge) || 0),
    });
    await logActivity('courier_update', `${name} (Rs ${Math.max(0, Number(charge) || 0)})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `couriers/${id}`);
  }
}

export async function deleteCourier(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'couriers', id));
    await logActivity('courier_delete', id);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `couriers/${id}`);
  }
}

// ---------- Staff Roles ----------
export async function fetchMyStaffRole(email: string): Promise<StaffRole | null> {
  const key = emailToKey(email);
  try {
    const snap = await getDoc(doc(db, 'staffRoles', key));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<StaffRole, 'id'>) };
  } catch {
    return null;
  }
}

export async function fetchAllStaffRoles(): Promise<StaffRole[]> {
  try {
    const snap = await getDocs(query(collection(db, 'staffRoles'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StaffRole, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'staffRoles');
  }
}

export async function upsertStaffRole(
  email: string,
  fullName: string,
  role: StaffRoleType
): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  const key = emailToKey(normalizedEmail);
  try {
    const ref = doc(db, 'staffRoles', key);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        email: normalizedEmail,
        fullName: fullName.trim().slice(0, 100),
        role,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email: normalizedEmail,
        fullName: fullName.trim().slice(0, 100),
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logActivity('staff_role_save', `${normalizedEmail} -> ${role}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `staffRoles/${key}`);
  }
}

export async function deleteStaffRole(id: string, email: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'staffRoles', id));
    await logActivity('staff_role_delete', email);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `staffRoles/${id}`);
  }
}

// ---------- Settings ----------
export async function saveStorefrontSettings(data: StorefrontSettings): Promise<void> {
  try {
    const cleanTiktokUrl = sanitizeTikTokUrl(data.tiktokUrl || '');
    const cleanTiktokVideos = normalizeTikTokVideoList(data.tiktokVideos || []);
    await setDoc(doc(db, 'settings', 'storefront'), {
      shopName: data.shopName.trim().slice(0, 80) || 'MS Glowing',
      whatsappNumber: data.whatsappNumber.replace(/\D/g, '').slice(0, 20),
      facebookUrl: data.facebookUrl.trim().slice(0, 250),
      tiktokUrl: cleanTiktokUrl.slice(0, 250),
      tiktokVideos: cleanTiktokVideos,
      deliveryNote: data.deliveryNote.trim().slice(0, 160),
      defaultDeliveryFee: Math.max(0, Number(data.defaultDeliveryFee) || 0),
      showColorsAsCards: data.showColorsAsCards !== false,
      updatedAt: serverTimestamp(),
    });
    await logActivity('settings_storefront', 'Updated storefront settings');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/storefront');
  }
}

export async function saveOperationsSettings(
  data: OperationsSettings,
  nextOrderNumber?: number
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const cleanProxyUrl = (data.smsProxyUrl || '').trim();
    const safeProxyUrl = cleanProxyUrl.startsWith('https://') ? cleanProxyUrl.slice(0, 250) : '';
    const cleanKoombiyoUrl = (data.koombiyoProxyUrl || '').trim();
    const safeKoombiyoUrl = cleanKoombiyoUrl.startsWith('https://') ? cleanKoombiyoUrl.slice(0, 250) : '';
    batch.set(doc(db, 'settings', 'operations'), {
      orderPrefix: data.orderPrefix.trim().slice(0, 12),
      defaultCourier: data.defaultCourier.trim().slice(0, 80),
      defaultCourierCharge: Math.max(0, Number(data.defaultCourierCharge) || 0),
      defaultExtraCharge: Math.max(0, Number(data.defaultExtraCharge) || 0),
      confirmTemplate: data.confirmTemplate.trim().slice(0, 600),
      dispatchTemplate: data.dispatchTemplate.trim().slice(0, 600),
      deliveredTemplate: data.deliveredTemplate.trim().slice(0, 600),
      smsEnabled: Boolean(data.smsEnabled),
      smsProxyUrl: safeProxyUrl,
      smsSenderId: (data.smsSenderId || 'TextLKDemo').trim().slice(0, 11),
      smsConfirmTemplate: (data.smsConfirmTemplate || DEFAULT_OPERATIONS_SETTINGS.smsConfirmTemplate || '').trim().slice(0, 320),
      smsReadyTemplate: (data.smsReadyTemplate || DEFAULT_OPERATIONS_SETTINGS.smsReadyTemplate || '').trim().slice(0, 320),
      smsDispatchTemplate: (data.smsDispatchTemplate || DEFAULT_OPERATIONS_SETTINGS.smsDispatchTemplate || '').trim().slice(0, 320),
      smsDeliveredTemplate: (data.smsDeliveredTemplate || DEFAULT_OPERATIONS_SETTINGS.smsDeliveredTemplate || '').trim().slice(0, 320),
      koombiyoEnabled: Boolean(data.koombiyoEnabled),
      koombiyoProxyUrl: safeKoombiyoUrl,
      updatedAt: serverTimestamp(),
    });
    if (typeof nextOrderNumber === 'number' && Number.isFinite(nextOrderNumber) && nextOrderNumber >= 1) {
      batch.set(doc(db, 'counters', 'orderNumber'), {
        next: Math.floor(nextOrderNumber),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await logActivity('settings_operations', 'Updated operations & templates');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/operations');
  }
}

export async function saveBillingSettings(data: BillingSettings): Promise<void> {
  try {
    const rawLink = (data.paymentLinkUrl || '').trim();
    const safeLink = rawLink.startsWith('https://') ? rawLink.slice(0, 250) : '';
    const rawDate = (data.nextDueDate || '').trim();
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
    await setDoc(doc(db, 'settings', 'billing'), {
      enabled: Boolean(data.enabled),
      planName: (data.planName || 'Monthly System & Support').trim().slice(0, 80),
      monthlyFee: Math.max(0, Math.min(1000000, Number(data.monthlyFee) || 0)),
      nextDueDate: safeDate,
      graceDays: Math.max(0, Math.min(60, Math.floor(Number(data.graceDays) || 0))),
      paymentLinkUrl: safeLink,
      paymentDetails: (data.paymentDetails || '').trim().slice(0, 400),
      billingWhatsapp: (data.billingWhatsapp || '').replace(/\D/g, '').slice(0, 20),
      suspended: Boolean(data.suspended),
      updatedAt: serverTimestamp(),
    });
    await logActivity(
      'settings_billing',
      `Updated monthly plan (${data.enabled ? 'enabled' : 'disabled'}, Rs ${Math.max(0, Number(data.monthlyFee) || 0)}${safeDate ? `, due ${safeDate}` : ''})`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/billing');
  }
}

export async function fetchOrderCounter(): Promise<number> {
  try {
    const snap = await getDoc(doc(db, 'counters', 'orderNumber'));
    if (!snap.exists()) return 1001;
    return Math.max(1, Math.floor(Number((snap.data() as { next?: number }).next) || 1001));
  } catch {
    return 1001;
  }
}

export async function fetchCustomers(): Promise<Customer[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'customers'), orderBy('updatedAt', 'desc'), limit(250))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Customer, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'customers');
  }
}

export async function fetchWaybillRanges(): Promise<WaybillRange[]> {
  try {
    const snap = await getDocs(query(collection(db, 'waybillRanges'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WaybillRange, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'waybillRanges');
  }
}

export async function fetchCouriers(): Promise<Courier[]> {
  try {
    const snap = await getDocs(query(collection(db, 'couriers'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Courier, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'couriers');
  }
}

export async function fetchActivityLogs(): Promise<ActivityLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(120))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'activityLogs');
  }
}

export interface ClearDatabaseOptions {
  orders: boolean;
  customers: boolean;
  products: boolean;
  couriersAndRanges: boolean;
  resetOrderCounter: boolean;
}

async function deleteDocRefsInChunks(refs: Array<ReturnType<typeof doc>>): Promise<number> {
  const CHUNK_SIZE = 200;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const slice = refs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    slice.forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
  return refs.length;
}

export async function clearDatabaseData(
  options: ClearDatabaseOptions
): Promise<{
  ordersDeleted: number;
  customersDeleted: number;
  productsDeleted: number;
  couriersDeleted: number;
  rangesDeleted: number;
}> {
  const result = {
    ordersDeleted: 0,
    customersDeleted: 0,
    productsDeleted: 0,
    couriersDeleted: 0,
    rangesDeleted: 0,
  };

  try {
    if (options.orders) {
      const ordersSnap = await getDocs(collection(db, 'orders'));
      const refs: Array<ReturnType<typeof doc>> = [];
      ordersSnap.docs.forEach((d) => {
        refs.push(d.ref);
        const orderNum = String(d.data()?.orderNumber || '').trim();
        if (orderNum) {
          refs.push(doc(db, 'orderTracking', orderNum));
        }
      });
      await deleteDocRefsInChunks(refs);
      result.ordersDeleted = ordersSnap.size;
    }

    if (options.customers) {
      const custSnap = await getDocs(collection(db, 'customers'));
      await deleteDocRefsInChunks(custSnap.docs.map((d) => d.ref));
      result.customersDeleted = custSnap.size;
    }

    if (options.products) {
      const [prodSnap, costSnap] = await Promise.all([
        getDocs(collection(db, 'products')),
        getDocs(collection(db, 'productCosts')),
      ]);
      const refs = [...prodSnap.docs.map((d) => d.ref), ...costSnap.docs.map((d) => d.ref)];
      await deleteDocRefsInChunks(refs);
      result.productsDeleted = prodSnap.size;
    }

    if (options.couriersAndRanges) {
      const [courierSnap, rangeSnap] = await Promise.all([
        getDocs(collection(db, 'couriers')),
        getDocs(collection(db, 'waybillRanges')),
      ]);
      const refs = [
        ...courierSnap.docs.map((d) => d.ref),
        ...rangeSnap.docs.map((d) => d.ref),
      ];
      await deleteDocRefsInChunks(refs);
      result.couriersDeleted = courierSnap.size;
      result.rangesDeleted = rangeSnap.size;
    }

    if (options.resetOrderCounter) {
      await setDoc(doc(db, 'counters', 'orderNumber'), {
        next: 1001,
        updatedAt: serverTimestamp(),
      });
    }

    await logActivity(
      'data_reset',
      `Cleared orders:${result.ordersDeleted}, customers:${result.customersDeleted}, products:${result.productsDeleted}, couriers:${result.couriersDeleted}, ranges:${result.rangesDeleted}${options.resetOrderCounter ? ', counter->1001' : ''}`
    );

    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'database_reset');
  }
}

export interface ParsedBackupData {
  products: Array<Record<string, unknown>>;
  couriers: Array<Record<string, unknown>>;
  waybillRanges: Array<Record<string, unknown>>;
  customers: Array<Record<string, unknown>>;
  storefrontSettings: Record<string, unknown> | null;
}

export function parseBackupPayload(rawJson: unknown): ParsedBackupData {
  if (Array.isArray(rawJson)) {
    return {
      products: rawJson.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object'),
      couriers: [],
      waybillRanges: [],
      customers: [],
      storefrontSettings: null,
    };
  }
  if (!rawJson || typeof rawJson !== 'object') {
    throw new Error('Invalid JSON backup format.');
  }
  const root = rawJson as Record<string, unknown>;
  const data = root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : root;
  const toArray = (v: unknown) =>
    Array.isArray(v)
      ? v.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      : [];
  const sf =
    data.storefrontSettings && typeof data.storefrontSettings === 'object'
      ? (data.storefrontSettings as Record<string, unknown>)
      : null;
  return {
    products: toArray(data.products),
    couriers: toArray(data.couriers),
    waybillRanges: toArray(data.waybillRanges),
    customers: toArray(data.customers),
    storefrontSettings: sf,
  };
}

export interface BackupImportOptions {
  products: boolean;
  couriers: boolean;
  waybillRanges: boolean;
  customers: boolean;
  storefrontSettings: boolean;
}

export interface BackupImportSummary {
  productsAdded: number;
  productsSkipped: number;
  couriersAdded: number;
  couriersSkipped: number;
  rangesAdded: number;
  rangesSkipped: number;
  customersAdded: number;
  storefrontUpdated: boolean;
}

export async function importFromBackupJson(
  rawJson: unknown,
  options: BackupImportOptions
): Promise<BackupImportSummary> {
  const parsed = parseBackupPayload(rawJson);
  const summary: BackupImportSummary = {
    productsAdded: 0,
    productsSkipped: 0,
    couriersAdded: 0,
    couriersSkipped: 0,
    rangesAdded: 0,
    rangesSkipped: 0,
    customersAdded: 0,
    storefrontUpdated: false,
  };

  try {
    const isValidDocId = (id: unknown): id is string =>
      typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

    // ---------- Products ----------
    if (options.products && parsed.products.length > 0) {
      const existingSnap = await getDocs(collection(db, 'products'));
      const existingIds = new Set<string>();
      const existingNames = new Set<string>();
      const existingSkus = new Set<string>();
      existingSnap.docs.forEach((d) => {
        existingIds.add(d.id);
        const data = d.data() as { name?: string; sku?: string };
        if (data.name) existingNames.add(data.name.trim().toLowerCase());
        if (data.sku) existingSkus.add(data.sku.trim().toLowerCase());
      });

      const toCreate: Array<{ refId: string | null; docData: Record<string, unknown>; cost: number }> = [];
      for (const raw of parsed.products) {
        const name = String(raw.name || '').trim().slice(0, 120);
        if (name.length < 2) {
          summary.productsSkipped += 1;
          continue;
        }
        const sku = String(raw.sku || '').trim().slice(0, 40);
        const nameKey = name.toLowerCase();
        const skuKey = sku.toLowerCase();
        const rawId = isValidDocId(raw.id) ? raw.id : null;

        if ((rawId && existingIds.has(rawId)) || existingNames.has(nameKey) || (skuKey && existingSkus.has(skuKey))) {
          summary.productsSkipped += 1;
          continue;
        }

        const categoryRaw = String(raw.category || 'Handbags').trim().slice(0, 60);
        const category = categoryRaw.length >= 2 ? categoryRaw : 'Handbags';
        const rawSlug = slugify(String(raw.slug || name)).slice(0, 140);
        const slug = rawSlug.length >= 2 ? rawSlug : 'bag-item';

        const images = Array.isArray(raw.images)
          ? raw.images.map((u) => normalizeStoredUrl(String(u || ''))).filter(Boolean).slice(0, 3)
          : [];

        const rawVariants = Array.isArray(raw.colorVariants) ? raw.colorVariants : [];
        const colorVariants: ProductColorVariant[] = rawVariants
          .map((v) => {
            if (!v || typeof v !== 'object') return null;
            const vr = v as Record<string, unknown>;
            const color = String(vr.color || '').trim().slice(0, 40);
            if (!color) return null;
            const image = vr.image ? normalizeStoredUrl(String(vr.image)) : '';
            const hasStock = typeof vr.stock === 'number' && Number.isFinite(vr.stock);
            const variant: ProductColorVariant = {
              color,
              image,
              ...(hasStock ? { stock: Math.max(0, Math.min(100000, Math.floor(vr.stock as number))) } : {}),
            };
            return variant;
          })
          .filter((v): v is ProductColorVariant => v !== null)
          .slice(0, 12);

        const colors =
          colorVariants.length > 0
            ? colorVariants.map((v) => v.color).join(', ').slice(0, 160)
            : String(raw.colors || '').trim().slice(0, 160);

        const price = Math.max(0, Math.min(10000000, Number(raw.price) || 0));
        const offerPrice = Math.max(0, Math.min(10000000, Number(raw.offerPrice) || 0));
        const stock = Math.max(0, Math.min(1000000, Math.floor(Number(raw.stock) || 0)));
        const lowStockThreshold = Math.max(
          0,
          Math.min(10000, Math.floor(Number(raw.lowStockThreshold ?? 3) || 3))
        );
        const cost = Math.max(0, Math.min(10000000, Number(raw.cost) || 0));

        const docData: Record<string, unknown> = {
          name,
          slug,
          category,
          description: String(raw.description || '').trim().slice(0, 1500),
          sku,
          material: String(raw.material || '').trim().slice(0, 120),
          dimensions: String(raw.dimensions || '').trim().slice(0, 120),
          strapType: String(raw.strapType || '').trim().slice(0, 120),
          colors,
          ...(colorVariants.length > 0 ? { colorVariants } : {}),
          capacity: String(raw.capacity || '').trim().slice(0, 160),
          price,
          offerPrice,
          stock,
          lowStockThreshold,
          images,
          active: raw.active !== false,
          featured: Boolean(raw.featured),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (rawId) existingIds.add(rawId);
        existingNames.add(nameKey);
        if (skuKey) existingSkus.add(skuKey);
        toCreate.push({ refId: rawId, docData, cost });
      }

      const CHUNK = 150; // 2 writes per product => 300 ops (< 500 Firestore batch limit)
      for (let i = 0; i < toCreate.length; i += CHUNK) {
        const slice = toCreate.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        for (const item of slice) {
          const ref = item.refId ? doc(db, 'products', item.refId) : doc(collection(db, 'products'));
          batch.set(ref, item.docData);
          batch.set(doc(db, 'productCosts', ref.id), {
            cost: item.cost,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      summary.productsAdded = toCreate.length;
    }

    // ---------- Couriers ----------
    if (options.couriers && parsed.couriers.length > 0) {
      const existingSnap = await getDocs(collection(db, 'couriers'));
      const existingNames = new Set(
        existingSnap.docs.map((d) => String(d.data()?.name || '').trim().toLowerCase())
      );
      const batch = writeBatch(db);
      let count = 0;
      for (const raw of parsed.couriers) {
        const name = String(raw.name || '').trim().slice(0, 80);
        if (!name || existingNames.has(name.toLowerCase())) {
          summary.couriersSkipped += 1;
          continue;
        }
        existingNames.add(name.toLowerCase());
        batch.set(doc(collection(db, 'couriers')), {
          name,
          phone: String(raw.phone || '').trim().slice(0, 30),
          charge: Math.max(0, Math.min(500000, Number(raw.charge) || 0)),
          createdAt: serverTimestamp(),
        });
        count += 1;
      }
      if (count > 0) await batch.commit();
      summary.couriersAdded = count;
    }

    // ---------- Waybill Ranges ----------
    if (options.waybillRanges && parsed.waybillRanges.length > 0) {
      const existingSnap = await getDocs(collection(db, 'waybillRanges'));
      const existingKeys = new Set(
        existingSnap.docs.map(
          (d) => `${String(d.data()?.startCode || '').trim().toUpperCase()}|${String(d.data()?.endCode || '').trim().toUpperCase()}`
        )
      );
      const batch = writeBatch(db);
      let count = 0;
      for (const raw of parsed.waybillRanges) {
        const label = String(raw.label || '').trim().slice(0, 80);
        const startCode = String(raw.startCode || '').trim().slice(0, 40);
        const endCode = String(raw.endCode || '').trim().slice(0, 40);
        const key = `${startCode.toUpperCase()}|${endCode.toUpperCase()}`;
        if (!label || !startCode || !endCode || existingKeys.has(key)) {
          summary.rangesSkipped += 1;
          continue;
        }
        existingKeys.add(key);
        batch.set(doc(collection(db, 'waybillRanges')), {
          label,
          startCode,
          endCode,
          createdAt: serverTimestamp(),
        });
        count += 1;
      }
      if (count > 0) await batch.commit();
      summary.rangesAdded = count;
    }

    // ---------- Customers ----------
    if (options.customers && parsed.customers.length > 0) {
      const validCustomers = parsed.customers
        .map((raw) => {
          const phone = normalizeSriLankaPhone(String(raw.phone || '')).slice(0, 20);
          const key = phoneToKey(phone);
          if (phone.length < 9 || !isValidDocId(key)) return null;
          return {
            key,
            data: {
              phone,
              name: String(raw.name || '').trim().slice(0, 120),
              address: String(raw.address || '').trim().slice(0, 400),
              district: String(raw.district || '').trim().slice(0, 60),
              city: String(raw.city || '').trim().slice(0, 80),
              postalCode: String(raw.postalCode || '').trim().slice(0, 20),
              orderCount: Math.max(0, Math.min(100000, Math.floor(Number(raw.orderCount) || 0))),
              updatedAt: serverTimestamp(),
            },
          };
        })
        .filter((c): c is NonNullable<typeof c> => c !== null);

      const CHUNK = 200;
      for (let i = 0; i < validCustomers.length; i += CHUNK) {
        const slice = validCustomers.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        for (const c of slice) {
          batch.set(doc(db, 'customers', c.key), c.data);
        }
        await batch.commit();
      }
      summary.customersAdded = validCustomers.length;
    }

    // ---------- Storefront Settings ----------
    if (options.storefrontSettings && parsed.storefrontSettings) {
      const s = parsed.storefrontSettings;
      const rawFb = String(s.facebookUrl || '').trim();
      const safeFb = rawFb.startsWith('https://') ? rawFb.slice(0, 250) : '';
      const safeTikTok = sanitizeTikTokUrl(String(s.tiktokUrl || '')).slice(0, 250);
      const safeTikTokVideos = normalizeTikTokVideoList(s.tiktokVideos);
      const rawWa = String(s.whatsappNumber || '').replace(/\D/g, '').slice(0, 20);
      if (rawWa.length >= 9) {
        await setDoc(doc(db, 'settings', 'storefront'), {
          shopName: String(s.shopName || 'MS Glowing').trim().slice(0, 80) || 'MS Glowing',
          whatsappNumber: rawWa,
          facebookUrl: safeFb,
          tiktokUrl: safeTikTok,
          tiktokVideos: safeTikTokVideos,
          deliveryNote: String(s.deliveryNote || '').trim().slice(0, 160),
          defaultDeliveryFee: Math.max(0, Math.min(100000, Number(s.defaultDeliveryFee) || 0)),
          showColorsAsCards: s.showColorsAsCards !== false,
          updatedAt: serverTimestamp(),
        });
        summary.storefrontUpdated = true;
      }
    }

    await logActivity(
      'backup_import',
      `Imported products:${summary.productsAdded} (skipped:${summary.productsSkipped}), couriers:${summary.couriersAdded}, ranges:${summary.rangesAdded}, customers:${summary.customersAdded}${summary.storefrontUpdated ? ', storefront settings' : ''}`
    );
    return summary;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'backup_import');
  }
}


