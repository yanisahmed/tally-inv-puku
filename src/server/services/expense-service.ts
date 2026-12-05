import 'server-only';

import { ExpenseModel, EXPENSE_CATEGORIES } from '@/server/db/models/expense.model';
import { withTransaction } from '@/server/db/client';
import { NotFoundError, ValidationError } from '@/server/errors';
import { buildDocumentNumber } from '@/lib/numbering';
import { nextDocumentSequence } from '@/server/services/numbering-service';
import { recordAudit } from '@/server/services/audit-service';

/**
 * Expense service.
 *
 * An expense reduces operating profit. It never touches stock, inventory
 * value, or any customer or supplier balance, and it never becomes a supplier
 * payment.
 */

export interface CreateExpenseInput {
  businessId: string;
  createdBy: string;
  businessDate: Date;
  categoryCode: string;
  amountMinor: number;
  method: string;
  description: string;
  reference?: string | null;
  idempotencyKey?: string | null;
  requestId?: string | null;
}

export interface CreateExpenseResult {
  expenseId: string;
  expenseNumber: string;
  amountMinor: number;
}

export async function createExpense(input: CreateExpenseInput): Promise<CreateExpenseResult> {
  if (input.amountMinor <= 0) {
    throw new ValidationError('The expense amount must be greater than zero.', [
      { field: 'amountMinor', message: 'Enter an amount greater than zero.' },
    ]);
  }

  if (!input.description || input.description.trim().length === 0) {
    throw new ValidationError('A description is required.', [
      { field: 'description', message: 'Describe what this expense was for.' },
    ]);
  }

  const category =
    EXPENSE_CATEGORIES.find((entry) => entry.code === input.categoryCode) ??
    EXPENSE_CATEGORIES.find((entry) => entry.code === 'other') ??
    { code: 'other', label: 'Other' };

  return withTransaction(async (session) => {
    const sequence = await nextDocumentSequence(
      input.businessId,
      'expense',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const [expense] = await ExpenseModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          expenseNumber: buildDocumentNumber(
            'expense',
            sequence,
            input.businessDate.toISOString().slice(0, 10),
          ),
          category: { code: category.code, label: category.label },
          amountMinor: input.amountMinor,
          businessDate: input.businessDate,
          method: input.method,
          description: input.description.trim(),
          reference: input.reference ?? null,
          status: 'posted',
          idempotencyKey: input.idempotencyKey ?? null,
        },
      ],
      { session },
    );

    const expenseId = String(expense._id);

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'expense.posted',
        entityType: 'expense',
        entityId: expenseId,
        after: { expenseNumber: expense.expenseNumber, amountMinor: input.amountMinor },
        requestId: input.requestId ?? null,
      },
      session,
    );

    return {
      expenseId,
      expenseNumber: expense.expenseNumber,
      amountMinor: input.amountMinor,
    };
  });
}

export interface ReverseExpenseInput {
  businessId: string;
  createdBy: string;
  expenseId: string;
  businessDate: Date;
  reason: string;
  requestId?: string | null;
}

/** Reverse a posted expense without deleting its history. */
export async function reverseExpense(
  input: ReverseExpenseInput,
): Promise<{ reversalId: string; expenseNumber: string }> {
  if (!input.reason || input.reason.trim().length === 0) {
    throw new ValidationError('A reason is required to reverse an expense.', [
      { field: 'reason', message: 'Tell us why this expense is being reversed.' },
    ]);
  }

  return withTransaction(async (session) => {
    const expense = await ExpenseModel.findOne(
      { _id: input.expenseId, businessId: input.businessId },
      null,
      { session },
    ).lean<{ _id: unknown; expenseNumber: string; status: string; method: string } | null>();

    if (!expense) {
      throw new NotFoundError('Expense not found in this business.');
    }

    if (expense.status === 'reversed') {
      throw new ValidationError('This expense has already been reversed.');
    }

    const expenseId = String(expense._id);

    await ExpenseModel.updateOne(
      { _id: expense._id, businessId: input.businessId },
      { $set: { status: 'reversed', reason: input.reason } },
      { session },
    );

    const sequence = await nextDocumentSequence(
      input.businessId,
      'expense',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const [reversal] = await ExpenseModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          expenseNumber: buildDocumentNumber(
            'expense',
            sequence,
            input.businessDate.toISOString().slice(0, 10),
          ),
          category: { code: 'reversal', label: 'Reversal' },
          amountMinor: 0,
          businessDate: input.businessDate,
          method: expense.method,
          description: `Reversal of ${expense.expenseNumber}: ${input.reason}`,
          status: 'posted',
          reversalOfExpenseId: expenseId,
          reason: input.reason,
        },
      ],
      { session },
    );

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'expense.reversed',
        entityType: 'expense',
        entityId: expenseId,
        before: { status: 'posted' },
        after: { status: 'reversed' },
        reason: input.reason,
        requestId: input.requestId ?? null,
      },
      session,
    );

    return { reversalId: String(reversal._id), expenseNumber: expense.expenseNumber };
  });
}

export interface ExpenseSummary {
  totalMinor: number;
  byCategory: Array<{ code: string; label: string; totalMinor: number }>;
}

/** Summarise expenses for a business date range. */
export async function summariseExpenses(
  businessId: string,
  range: { gte: Date; lt: Date },
): Promise<ExpenseSummary> {
  const expenses = await ExpenseModel.find({
    businessId,
    status: 'posted',
    businessDate: { $gte: range.gte, $lt: range.lt },
  })
    .select('category amountMinor')
    .lean<Array<{ category: { code: string; label: string }; amountMinor: number }>>();

  const totals = new Map<string, { code: string; label: string; totalMinor: number }>();

  for (const expense of expenses) {
    const existing = totals.get(expense.category.code);

    if (existing) {
      existing.totalMinor += expense.amountMinor;
    } else {
      totals.set(expense.category.code, {
        code: expense.category.code,
        label: expense.category.label,
        totalMinor: expense.amountMinor,
      });
    }
  }

  return {
    totalMinor: expenses.reduce((total, expense) => total + expense.amountMinor, 0),
    byCategory: Array.from(totals.values()).sort((left, right) => right.totalMinor - left.totalMinor),
  };
}
