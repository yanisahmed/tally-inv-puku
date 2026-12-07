import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

export const EXPENSE_CATEGORIES = [
  { code: 'rent', label: 'Rent' },
  { code: 'transport', label: 'Transport' },
  { code: 'electricity', label: 'Electricity' },
  { code: 'utilities', label: 'Utilities' },
  { code: 'salary', label: 'Salary' },
  { code: 'food', label: 'Food' },
  { code: 'maintenance', label: 'Maintenance' },
  { code: 'packaging', label: 'Packaging' },
  { code: 'other', label: 'Other' },
] as const;

/**
 * Posted operating expense.
 *
 * An expense reduces operating profit. It never affects inventory quantity,
 * inventory value, or any customer or supplier balance.
 */
const expenseSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },

    expenseNumber: { type: String, required: true },

    category: {
      code: { type: String, required: true, trim: true },
      label: { type: String, required: true, trim: true },
    },

    amountMinor: { type: Number, required: true, min: 1 },
    businessDate: { type: Date, required: true },
    method: { type: String, required: true },

    description: { type: String, required: true, trim: true, maxlength: 300 },
    reference: { type: String, default: null, trim: true, maxlength: 120 },

    status: { type: String, enum: ['posted', 'reversed'], default: 'posted', index: true },
    reversalOfExpenseId: { type: Schema.Types.ObjectId, default: null },
    reason: { type: String, default: null, trim: true, maxlength: 200 },

    idempotencyKey: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'expenses' },
);

applyConnectionGuard(expenseSchema);

expenseSchema.index({ businessId: 1, expenseNumber: 1 }, { unique: true });
expenseSchema.index({ businessId: 1, businessDate: -1 });
expenseSchema.index({ businessId: 1, 'category.code': 1, businessDate: -1 });
expenseSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

export type ExpenseDocument = InferSchemaType<typeof expenseSchema>;

export const ExpenseModel = models.Expense ?? model('Expense', expenseSchema);
