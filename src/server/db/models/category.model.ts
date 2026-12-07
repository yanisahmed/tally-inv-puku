import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

import { PRODUCT_UNITS } from '@/lib/quantity';

/**
 * Product category. Archived categories stay referenced by historical products.
 */
const categorySchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 80 },
    status: { type: String, enum: ['active', 'archived'], default: 'active', index: true },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'categories' },
);

applyConnectionGuard(categorySchema);

categorySchema.index({ businessId: 1, slug: 1 }, { unique: true });
categorySchema.index({ businessId: 1, status: 1 });

export type CategoryDocument = InferSchemaType<typeof categorySchema>;

export const CategoryModel = models.Category ?? model('Category', categorySchema);

export { PRODUCT_UNITS };
