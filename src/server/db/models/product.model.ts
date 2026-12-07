import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

import { PRODUCT_UNITS } from '@/lib/quantity';

/**
 * Product master and the maintained stock projection.
 *
 * `stockQuantity`, `inventoryValueMinor` and `averageCostMinor` are read models
 * kept in step with the stock movement ledger inside the same transaction.
 * They are never written through a generic product update.
 */
const productSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 60 },
    barcode: { type: String, trim: true, default: null, maxlength: 60 },
    unit: { type: String, enum: PRODUCT_UNITS, required: true },

    // Prices are integer BDT poisha.
    purchaseCostMinor: { type: Number, required: true, min: 0, default: 0 },
    sellingPriceMinor: { type: Number, required: true, min: 0, default: 0 },

    // Stock projection. Quantity is scaled by 1000 to keep decimals exact.
    stockQuantity: { type: Number, required: true, default: 0 },
    inventoryValueMinor: { type: Number, required: true, default: 0 },
    averageCostMinor: { type: Number, required: true, default: 0 },

    lowStockThreshold: { type: Number, required: true, default: 0 },

    isArchived: { type: Boolean, default: false, index: true },
    version: { type: Number, required: true, default: 1 },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'products' },
);

applyConnectionGuard(productSchema);

// SKU is unique per business.
productSchema.index({ businessId: 1, sku: 1 }, { unique: true });
// Barcode is unique per business when present.
productSchema.index(
  { businessId: 1, barcode: 1 },
  { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } },
);
productSchema.index({ businessId: 1, isArchived: 1, name: 1 });
productSchema.index({ businessId: 1, isArchived: 1, stockQuantity: 1 });

export type ProductDocument = InferSchemaType<typeof productSchema>;

export const ProductModel = models.Product ?? model('Product', productSchema);
