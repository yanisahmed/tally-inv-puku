import 'server-only';

import { CategoryModel } from '@/server/db/models/category.model';
import { ProductModel } from '@/server/db/models/product.model';
import { withTransaction } from '@/server/db/client';
import { ConflictError, NotFoundError, ValidationError } from '@/server/errors';
import { parseQuantity, parseQuantityAllowZero } from '@/lib/quantity';
import { applyStockMovement } from '@/server/services/inventory-service';
import { recordAudit } from '@/server/services/audit-service';

/**
 * Product service.
 *
 * Opening stock is recorded as an immutable adjustment so the stock history is
 * complete from the first entry. The product projection is never written
 * directly by a generic update.
 */

export interface CreateProductInput {
  businessId: string;
  createdBy: string;
  businessDate: Date;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  categoryId?: string | null;
  unit: string;
  purchaseCostMinor: number;
  sellingPriceMinor: number;
  lowStockThreshold?: number;
  openingStock?: string | null;
  idempotencyKey?: string | null;
  requestId?: string | null;
}

export interface ProductSummary {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  purchaseCostMinor: number;
  sellingPriceMinor: number;
  stockQuantity: number;
  lowStockThreshold: number;
  isArchived: boolean;
  category: { id: string; name: string } | null;
}

/**
 * Load the category a product belongs to.
 *
 * The stored field is the category id, but the API answers with the category
 * name as well, so the category is fetched separately. A product without a
 * category has none.
 */
async function loadProductCategory(
  businessId: string,
  categoryId: string | null | undefined,
): Promise<{ _id: unknown; name: string } | null> {
  if (!categoryId) return null;

  const category = await CategoryModel.findOne(
    { _id: categoryId, businessId },
    { _id: 1, name: 1 },
  ).lean<{ _id: unknown; name: string } | null>();

  return category;
}

export async function createProduct(input: CreateProductInput): Promise<ProductSummary> {
  // A SKU is optional, so an empty one is stored as null and no uniqueness
  // check is made for it.
  const sku = input.sku?.trim().toUpperCase() || null;

  if (sku) {
    const duplicate = await ProductModel.findOne({ businessId: input.businessId, sku }).lean<{ _id: unknown } | null>();

    if (duplicate) {
      throw new ConflictError(`The SKU ${sku} is already used by another product.`);
    }
  }

  if (input.barcode) {
    const barcodeDuplicate = await ProductModel.findOne({
      businessId: input.businessId,
      barcode: input.barcode,
    }).lean<{ _id: unknown } | null>();

    if (barcodeDuplicate) {
      throw new ConflictError(`The barcode ${input.barcode} is already used by another product.`);
    }
  }

  if (input.categoryId) {
    const category = await CategoryModel.findOne(
      { _id: input.categoryId, businessId: input.businessId },
      { _id: 1 },
    ).lean<{ _id: unknown } | null>();

    if (!category) {
      throw new NotFoundError('Category not found in this business.');
    }
  }

  const openingQuantity = parseQuantityAllowZero(input.openingStock ?? '0');
  const lowStockThreshold = parseQuantityAllowZero(String(input.lowStockThreshold ?? 0));

  return withTransaction(async (session) => {
    const [product] = await ProductModel.create(
      [
        {
          businessId: input.businessId,
          categoryId: input.categoryId ?? null,
          name: input.name.trim(),
          sku,
          barcode: input.barcode?.trim() || null,
          unit: input.unit,
          purchaseCostMinor: input.purchaseCostMinor,
          sellingPriceMinor: input.sellingPriceMinor,
          stockQuantity: 0,
          inventoryValueMinor: 0,
          averageCostMinor: 0,
          lowStockThreshold,
          isArchived: false,
          version: 1,
        },
      ],
      { session },
    );

    const productId = String(product._id);

    // Opening stock is an auditable movement, not a silent starting number.
    if (openingQuantity > 0) {
      await applyStockMovement(
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          productId,
          type: 'opening',
          quantity: openingQuantity,
          unitCostMinor: input.purchaseCostMinor,
          sourceType: 'product_opening',
          sourceDocumentId: productId,
          sourceLineId: `${productId}:opening`,
          reason: 'Opening stock',
          businessDate: input.businessDate,
          idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:opening` : null,
        },
        session,
      );
    }

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'product.created',
        entityType: 'product',
        entityId: productId,
        after: { name: product.name, sku, openingQuantity },
        requestId: input.requestId ?? null,
      },
      session,
    );

    const stored = await ProductModel.findById(product._id)
      .session(session)
      .lean<{
        _id: unknown;
        name: string;
        sku: string | null;
        barcode: string | null;
        unit: string;
        purchaseCostMinor: number;
        sellingPriceMinor: number;
        stockQuantity: number;
        lowStockThreshold: number;
        isArchived: boolean;
        categoryId: string | null;
      } | null>();

    // The category is answered with its name, so it is read separately.
    const category = await loadProductCategory(input.businessId, stored!.categoryId);

    return toProductSummary(stored!, category);
  });
}

/** Fields a product update may change. Stock and value are never included. */
export interface UpdateProductInput {
  businessId: string;
  createdBy: string;
  productId: string;
  name?: string;
  barcode?: string | null;
  categoryId?: string | null;
  unit?: string;
  purchaseCostMinor?: number;
  sellingPriceMinor?: number;
  lowStockThreshold?: number;
  requestId?: string | null;
}

export async function updateProduct(input: UpdateProductInput): Promise<ProductSummary> {
  const update: Record<string, unknown> = {};

  if (input.name !== undefined) update.name = input.name.trim();
  if (input.barcode !== undefined) update.barcode = input.barcode?.trim() || null;
  if (input.categoryId !== undefined) update.categoryId = input.categoryId;
  if (input.unit !== undefined) update.unit = input.unit;
  if (input.purchaseCostMinor !== undefined) update.purchaseCostMinor = input.purchaseCostMinor;
  if (input.sellingPriceMinor !== undefined) update.sellingPriceMinor = input.sellingPriceMinor;
  if (input.lowStockThreshold !== undefined) {
    update.lowStockThreshold = parseQuantityAllowZero(String(input.lowStockThreshold));
  }

  // A category from another business must never be attached to a product.
  if (input.categoryId) {
    const category = await CategoryModel.findOne(
      { _id: input.categoryId, businessId: input.businessId },
      { _id: 1 },
    ).lean<{ _id: unknown } | null>();

    if (!category) {
      throw new NotFoundError('Category not found in this business.');
    }
  }

  const product = await ProductModel.findOneAndUpdate(
    { _id: input.productId, businessId: input.businessId },
    { $set: update, $inc: { version: 1 } },
    { new: true },
  ).lean<{
    _id: unknown;
    name: string;
    sku: string | null;
    barcode: string | null;
    unit: string;
    purchaseCostMinor: number;
    sellingPriceMinor: number;
    stockQuantity: number;
    lowStockThreshold: number;
    isArchived: boolean;
    categoryId: string | null;
  } | null>();

  if (!product) {
    throw new NotFoundError('Product not found in this business.');
  }

  await recordAudit({
    businessId: input.businessId,
    actorUserId: input.createdBy,
    action: 'product.updated',
    entityType: 'product',
    entityId: input.productId,
    after: update,
    requestId: input.requestId ?? null,
  });

  const category = await loadProductCategory(input.businessId, product.categoryId);

  return toProductSummary(product, category);
}

export interface AdjustStockInput {
  businessId: string;
  createdBy: string;
  productId: string;
  direction: 'in' | 'out';
  quantity: string;
  reason: string;
  notes?: string | null;
  businessDate: Date;
  idempotencyKey?: string | null;
  requestId?: string | null;
}

export interface AdjustStockResult {
  movementId: string;
  productId: string;
  quantityBefore: number;
  quantityAfter: number;
  averageCostMinor: number;
}

/**
 * Record a manual stock adjustment.
 *
 * A reason is always required and the stock can never become negative.
 */
export async function adjustStock(input: AdjustStockInput): Promise<AdjustStockResult> {
  if (!input.reason || input.reason.trim().length === 0) {
    throw new ValidationError('A reason is required for a stock adjustment.', [
      { field: 'reason', message: 'Choose a reason for this adjustment.' },
    ]);
  }

  const quantity = parseQuantity(input.quantity);

  return withTransaction(async (session) => {
    const result = await applyStockMovement(
      {
        businessId: input.businessId,
        createdBy: input.createdBy,
        productId: input.productId,
        type: input.direction === 'in' ? 'adjustment_in' : 'adjustment_out',
        quantity: input.direction === 'in' ? quantity : -quantity,
        unitCostMinor: 0,
        sourceType: 'adjustment',
        sourceDocumentId: input.productId,
        sourceLineId: null,
        reason: input.reason.trim(),
        businessDate: input.businessDate,
        idempotencyKey: input.idempotencyKey ?? null,
      },
      session,
    );

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'stock.adjusted',
        entityType: 'product',
        entityId: input.productId,
        before: { stockQuantity: result.quantityBefore },
        after: { stockQuantity: result.quantityAfter },
        reason: input.reason.trim(),
        requestId: input.requestId ?? null,
      },
      session,
    );

    return {
      movementId: result.movementId,
      productId: input.productId,
      quantityBefore: result.quantityBefore,
      quantityAfter: result.quantityAfter,
      averageCostMinor: result.averageCostMinor,
    };
  });
}

/** Archive a product. Historical transactions keep referencing it. */
export async function archiveProduct(
  businessId: string,
  productId: string,
  createdBy: string,
  requestId?: string | null,
): Promise<void> {
  const product = await ProductModel.findOneAndUpdate(
    { _id: productId, businessId },
    { $set: { isArchived: true }, $inc: { version: 1 } },
    { new: true },
  ).lean<{ name: string } | null>();

  if (!product) {
    throw new NotFoundError('Product not found in this business.');
  }

  await recordAudit({
    businessId,
    actorUserId: createdBy,
    action: 'product.archived',
    entityType: 'product',
    entityId: productId,
    after: { name: product.name, isArchived: true },
    requestId: requestId ?? null,
  });
}

/** Restore an archived product so it can be sold again. */
export async function restoreProduct(
  businessId: string,
  productId: string,
  createdBy: string,
  requestId?: string | null,
): Promise<void> {
  const product = await ProductModel.findOneAndUpdate(
    { _id: productId, businessId, isArchived: true },
    { $set: { isArchived: false }, $inc: { version: 1 } },
    { new: true },
  ).lean<{ name: string } | null>();

  if (!product) {
    throw new NotFoundError('Product not found in this business.');
  }

  await recordAudit({
    businessId,
    actorUserId: createdBy,
    action: 'product.restored',
    entityType: 'product',
    entityId: productId,
    after: { name: product.name, isArchived: false },
    requestId: requestId ?? null,
  });
}

export interface ListProductsOptions {
  businessId: string;
  page: number;
  limit: number;
  search?: string;
  categoryId?: string;
  status?: 'active' | 'archived' | 'all';
  stockStatus?: 'low' | 'out' | 'available';
  sort?: 'name' | 'stock' | 'price' | 'updatedAt';
}

export interface ListProductsResult {
  items: ProductSummary[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** List products with search, filters and sorting. */
export async function listProducts(options: ListProductsOptions): Promise<ListProductsResult> {
  const filter: Record<string, unknown> = { businessId: options.businessId };

  if (options.status && options.status !== 'all') {
    filter.isArchived = options.status === 'archived';
  }

  if (options.categoryId) {
    filter.categoryId = options.categoryId;
  }

  if (options.search) {
    const escaped = options.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { sku: { $regex: escaped, $options: 'i' } },
      { barcode: { $regex: escaped, $options: 'i' } },
    ];
  }

  // The stock status compares the projected quantity with each product's own
  // threshold, so it has to run inside the database query. Filtering after
  // pagination would return short pages and inaccurate totals.
  if (options.stockStatus === 'out') {
    filter.stockQuantity = { $lte: 0 };
  } else if (options.stockStatus === 'low') {
    filter.stockQuantity = { $gt: 0 };
    filter.$expr = { $lte: ['$stockQuantity', '$lowStockThreshold'] };
  } else if (options.stockStatus === 'available') {
    filter.$expr = { $gt: ['$stockQuantity', '$lowStockThreshold'] };
  }

  const sortMap: Record<string, Record<string, 1 | -1>> = {
    name: { name: 1 },
    stock: { stockQuantity: -1 },
    price: { sellingPriceMinor: -1 },
    updatedAt: { updatedAt: -1 },
  };

  const [products, total] = await Promise.all([
    ProductModel.find(filter)
      .sort(sortMap[options.sort ?? 'name'])
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .populate<{ categoryId: { _id: unknown; name: string } | null }>('categoryId', '_id name')
      .lean<
        Array<{
          _id: unknown;
          name: string;
          sku: string | null;
          barcode: string | null;
          unit: string;
          purchaseCostMinor: number;
          sellingPriceMinor: number;
          stockQuantity: number;
          lowStockThreshold: number;
          isArchived: boolean;
          categoryId: { _id: unknown; name: string } | null;
        }>
      >(),
    ProductModel.countDocuments(filter),
  ]);

  const items = products.map((product) => toProductSummary(product, product.categoryId));

  return {
    items,
    page: options.page,
    limit: options.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / options.limit)),
  };
}

/** Convert a stored product into the API shape. */
export function toProductSummary(
  product: {
    _id: unknown;
    name: string;
    sku: string | null;
    barcode: string | null;
    unit: string;
    purchaseCostMinor: number;
    sellingPriceMinor: number;
    stockQuantity: number;
    lowStockThreshold: number;
    isArchived: boolean;
  },
  category: { _id: unknown; name: string } | null,
): ProductSummary {
  return {
    id: String(product._id),
    name: product.name,
    sku: product.sku,
    barcode: product.barcode,
    unit: product.unit,
    purchaseCostMinor: product.purchaseCostMinor,
    sellingPriceMinor: product.sellingPriceMinor,
    stockQuantity: product.stockQuantity,
    lowStockThreshold: product.lowStockThreshold,
    isArchived: product.isArchived,
    category: category ? { id: String(category._id), name: category.name } : null,
  };
}
