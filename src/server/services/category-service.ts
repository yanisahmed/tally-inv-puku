import 'server-only';

import { Types } from 'mongoose';

import { CategoryModel } from '@/server/db/models/category.model';
import { ProductModel } from '@/server/db/models/product.model';
import { ConflictError, NotFoundError, ValidationError } from '@/server/errors';
import { recordAudit } from '@/server/services/audit-service';

/**
 * Category service.
 *
 * A category groups products. It is archived rather than deleted so that past
 * products keep referring to it, and it can be restored later.
 */

export interface CategorySummary {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'archived';
  productCount: number;
}

/**
 * Turn a category name into a URL-safe slug.
 *
 * Bangla and other non-Latin names keep their characters, because a slug is
 * only ever used as a uniqueness key and never shown to the merchant.
 */
function slugify(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9ঀ-৿]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return slug.slice(0, 80);
}

export interface CreateCategoryInput {
  businessId: string;
  createdBy: string;
  name: string;
  requestId?: string | null;
}

export async function createCategory(input: CreateCategoryInput): Promise<CategorySummary> {
  const name = input.name.trim();

  if (name.length === 0) {
    throw new ValidationError('A category name is required.', [
      { field: 'name', message: 'Enter a category name.' },
    ]);
  }

  const slug = slugify(name);

  if (slug.length === 0) {
    throw new ValidationError('A category name is required.', [
      { field: 'name', message: 'Enter a category name.' },
    ]);
  }

  const duplicate = await CategoryModel.findOne({
    businessId: input.businessId,
    slug,
  }).lean<{ name: string } | null>();

  if (duplicate) {
    throw new ConflictError(`The category ${duplicate.name} already exists.`);
  }

  const [category] = await CategoryModel.create([
    {
      businessId: input.businessId,
      name,
      slug,
      status: 'active',
    },
  ]);

  await recordAudit({
    businessId: input.businessId,
    actorUserId: input.createdBy,
    action: 'category.created',
    entityType: 'category',
    entityId: String(category._id),
    after: { name: category.name, slug },
    requestId: input.requestId ?? null,
  });

  return toCategorySummary(category, 0);
}

/** Fields a category update may change. */
export interface UpdateCategoryInput {
  businessId: string;
  createdBy: string;
  categoryId: string;
  name?: string;
  requestId?: string | null;
}

export async function updateCategory(input: UpdateCategoryInput): Promise<CategorySummary> {
  if (input.name !== undefined && input.name.trim().length === 0) {
    throw new ValidationError('A category name is required.', [
      { field: 'name', message: 'Enter a category name.' },
    ]);
  }

  const update: Record<string, unknown> = {};

  if (input.name !== undefined) {
    const name = input.name.trim();
    const slug = slugify(name);

    if (slug.length === 0) {
      throw new ValidationError('A category name is required.', [
        { field: 'name', message: 'Enter a category name.' },
      ]);
    }

    const duplicate = await CategoryModel.findOne({
      businessId: input.businessId,
      slug,
      _id: { $ne: input.categoryId },
    }).lean<{ name: string } | null>();

    if (duplicate) {
      throw new ConflictError(`The category ${duplicate.name} already exists.`);
    }

    update.name = name;
    update.slug = slug;
  }

  const category = await CategoryModel.findOneAndUpdate(
    { _id: input.categoryId, businessId: input.businessId },
    { $set: update },
    { new: true },
  ).lean<{
    _id: unknown;
    name: string;
    slug: string;
    status: 'active' | 'archived';
  } | null>();

  if (!category) {
    throw new NotFoundError('Category not found in this business.');
  }

  await recordAudit({
    businessId: input.businessId,
    actorUserId: input.createdBy,
    action: 'category.updated',
    entityType: 'category',
    entityId: input.categoryId,
    after: update,
    requestId: input.requestId ?? null,
  });

  const productCount = await ProductModel.countDocuments({
    businessId: input.businessId,
    categoryId: input.categoryId,
  });

  return toCategorySummary(category, productCount);
}

/**
 * Archive a category.
 *
 * The category is archived rather than deleted so that past products keep
 * referring to it. It can be restored later.
 */
export async function archiveCategory(
  businessId: string,
  categoryId: string,
  createdBy: string,
  requestId?: string | null,
): Promise<void> {
  const category = await CategoryModel.findOneAndUpdate(
    { _id: categoryId, businessId },
    { $set: { status: 'archived' } },
    { new: true },
  ).lean<{ name: string } | null>();

  if (!category) {
    throw new NotFoundError('Category not found in this business.');
  }

  await recordAudit({
    businessId,
    actorUserId: createdBy,
    action: 'category.archived',
    entityType: 'category',
    entityId: categoryId,
    after: { name: category.name, status: 'archived' },
    requestId: requestId ?? null,
  });
}

/** Restore an archived category so it can be used again. */
export async function restoreCategory(
  businessId: string,
  categoryId: string,
  createdBy: string,
  requestId?: string | null,
): Promise<void> {
  const category = await CategoryModel.findOneAndUpdate(
    { _id: categoryId, businessId, status: 'archived' },
    { $set: { status: 'active' } },
    { new: true },
  ).lean<{ name: string } | null>();

  if (!category) {
    throw new NotFoundError('Category not found in this business.');
  }

  await recordAudit({
    businessId,
    actorUserId: createdBy,
    action: 'category.restored',
    entityType: 'category',
    entityId: categoryId,
    after: { name: category.name, status: 'active' },
    requestId: requestId ?? null,
  });
}

export interface ListCategoriesOptions {
  businessId: string;
  status?: 'active' | 'archived' | 'all';
  search?: string;
}

export interface ListCategoriesResult {
  items: CategorySummary[];
}

/** List the categories of a business with the number of products in each. */
export async function listCategories(
  options: ListCategoriesOptions,
): Promise<ListCategoriesResult> {
  const filter: Record<string, unknown> = { businessId: options.businessId };

  if (options.status && options.status !== 'all') {
    filter.status = options.status;
  }

  if (options.search) {
    const escaped = options.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.name = { $regex: escaped, $options: 'i' };
  }

  const categories = await CategoryModel.find(filter)
    .sort({ name: 1 })
    .lean<
      Array<{
        _id: unknown;
        name: string;
        slug: string;
        status: 'active' | 'archived';
      }>
    >();

  // The product count is gathered in one query rather than one per category.
  // An aggregation pipeline skips Mongoose's casting, so the business id is
  // cast here; otherwise the match would find nothing.
  const counts = await ProductModel.aggregate<{ _id: unknown; total: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(options.businessId),
        categoryId: { $ne: null },
      },
    },
    { $group: { _id: '$categoryId', total: { $sum: 1 } } },
  ]);

  const countById = new Map(counts.map((entry) => [String(entry._id), entry.total]));

  return {
    items: categories.map((category) =>
      toCategorySummary(category, countById.get(String(category._id)) ?? 0),
    ),
  };
}

/** Convert a stored category into the API shape. */
export function toCategorySummary(
  category: {
    _id: unknown;
    name: string;
    slug: string;
    status: 'active' | 'archived';
  },
  productCount: number,
): CategorySummary {
  return {
    id: String(category._id),
    name: category.name,
    slug: category.slug,
    status: category.status,
    productCount,
  };
}
