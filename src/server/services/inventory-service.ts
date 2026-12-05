import 'server-only';

import type { ClientSession } from 'mongoose';

import { ProductModel } from '@/server/db/models/product.model';
import { StockMovementModel, type StockMovementType } from '@/server/db/models/stock-movement.model';
import {
  applyPurchase,
  applyPurchaseReturn,
  applyQuantityAdjustment,
  applySale,
  applySalesReturn,
  reversePurchase,
  reverseSale,
  valueOfQuantity,
  type InventoryState,
} from '@/lib/finance/cost';
import { InsufficientStockError } from '@/server/errors';

/**
 * Inventory service.
 *
 * `stockMovements` is the authoritative ledger. The product projection is
 * updated in the same transaction as every movement, so the two can never
 * drift apart.
 */

export interface ProductStockSnapshot {
  productId: string;
  name: string;
  sku: string;
  unit: string;
  quantity: number;
  valueMinor: number;
  averageCostMinor: number;
}

/** Read the current stock projection for a product within the business. */
export async function getProductStock(
  businessId: string,
  productId: string,
  session?: ClientSession,
): Promise<ProductStockSnapshot> {
  const product = await ProductModel.findOne(
    { _id: productId, businessId },
    { name: 1, sku: 1, unit: 1, stockQuantity: 1, inventoryValueMinor: 1, averageCostMinor: 1 },
    session ? { session } : undefined,
  ).lean<{
    _id: unknown;
    name: string;
    sku: string;
    unit: string;
    stockQuantity: number;
    inventoryValueMinor: number;
    averageCostMinor: number;
  } | null>();

  if (!product) {
    throw new Error('Product not found in this business.');
  }

  return {
    productId: String(product._id),
    name: product.name,
    sku: product.sku,
    unit: product.unit,
    quantity: product.stockQuantity,
    valueMinor: product.inventoryValueMinor,
    averageCostMinor: product.averageCostMinor,
  };
}

export interface RecordMovementInput {
  businessId: string;
  createdBy: string;
  productId: string;
  type: StockMovementType;
  quantity: number;
  unitCostMinor: number;
  sourceType: string;
  sourceDocumentId: string;
  sourceLineId?: string | null;
  reason?: string | null;
  businessDate: Date;
  idempotencyKey?: string | null;
}

export interface MovementResult {
  movementId: string;
  quantityBefore: number;
  quantityAfter: number;
  valueBeforeMinor: number;
  valueAfterMinor: number;
  averageCostMinor: number;
  cogsMinor?: number;
}

/**
 * Apply a stock change and write the matching movement record.
 *
 * The projection update uses an optimistic version check so two concurrent
 * sales cannot both read the same quantity and each deduct it.
 */
export async function applyStockMovement(
  input: RecordMovementInput,
  session: ClientSession,
  options: { allowNegativeStock?: boolean } = {},
): Promise<MovementResult> {
  const product = await ProductModel.findOne(
    { _id: input.productId, businessId: input.businessId },
    { stockQuantity: 1, inventoryValueMinor: 1, averageCostMinor: 1, name: 1, unit: 1, version: 1 },
    { session },
  ).lean<{
    _id: unknown;
    name: string;
    unit: string;
    stockQuantity: number;
    inventoryValueMinor: number;
    averageCostMinor: number;
    version: number;
  } | null>();

  if (!product) {
    throw new Error('Product not found in this business.');
  }

  const state: InventoryState = {
    quantity: product.stockQuantity,
    valueMinor: product.inventoryValueMinor,
  };

  const result = applyMovementByType(state, input, product.name);

  if (result.quantity < 0 && !options.allowNegativeStock) {
    throw new InsufficientStockError(
      input.productId,
      product.name,
      String(Math.abs(input.quantity) / 1000),
      String(product.stockQuantity / 1000),
    );
  }

  // Optimistic concurrency: the version must still match what we read.
  const updated = await ProductModel.updateOne(
    { _id: input.productId, businessId: input.businessId, version: product.version },
    {
      $set: {
        stockQuantity: result.quantity,
        inventoryValueMinor: result.valueMinor,
        averageCostMinor: result.averageCostMinor,
      },
      $inc: { version: 1 },
    },
    { session },
  );

  if (updated.modifiedCount === 0) {
    throw new Error('The stock changed while this transaction was running. Please retry.');
  }

  const [movement] = await StockMovementModel.create(
    [
      {
        businessId: input.businessId,
        createdBy: input.createdBy,
        productId: input.productId,
        type: input.type,
        quantity: input.quantity,
        quantityBefore: state.quantity,
        quantityAfter: result.quantity,
        unitCostMinor: input.unitCostMinor,
        // The movement records the total value of the line, so the ledger sum
        // reconciles with the product inventory value.
        valueInMinor:
          input.quantity > 0
            ? valueOfQuantity(Math.abs(input.quantity), Math.abs(input.unitCostMinor))
            : 0,
        valueOutMinor:
          input.quantity < 0
            ? valueOfQuantity(Math.abs(input.quantity), Math.abs(input.unitCostMinor))
            : 0,
        costBeforeMinor: state.valueMinor,
        costAfterMinor: result.valueMinor,
        sourceType: input.sourceType,
        sourceDocumentId: input.sourceDocumentId,
        sourceLineId: input.sourceLineId ?? null,
        reason: input.reason ?? null,
        businessDate: input.businessDate,
        idempotencyKey: input.idempotencyKey ?? null,
      },
    ],
    { session },
  );

  return {
    movementId: movement._id.toString(),
    quantityBefore: state.quantity,
    quantityAfter: result.quantity,
    valueBeforeMinor: state.valueMinor,
    valueAfterMinor: result.valueMinor,
    averageCostMinor: result.averageCostMinor,
    ...('cogsMinor' in result ? { cogsMinor: result.cogsMinor } : {}),
  };
}

/** Dispatch a movement type to the matching cost calculation. */
function applyMovementByType(
  state: InventoryState,
  input: RecordMovementInput,
  productName: string,
): { quantity: number; valueMinor: number; averageCostMinor: number; cogsMinor?: number } {
  switch (input.type) {
    case 'opening':
    case 'purchase': {
      // The cost helpers work in total line value, so the unit cost is
      // multiplied by the scaled quantity before it is applied.
      const value = valueOfQuantity(Math.abs(input.quantity), Math.abs(input.unitCostMinor));
      return applyPurchase(state, input.quantity, value);
    }

    case 'sale': {
      const result = applySale(state, Math.abs(input.quantity));
      return { ...result, cogsMinor: result.cogsMinor };
    }

    case 'sales_return':
      return applySalesReturn(state, Math.abs(input.quantity), input.unitCostMinor);

    case 'purchase_return':
      return applyPurchaseReturn(state, Math.abs(input.quantity), input.unitCostMinor);

    case 'sale_cancellation':
      return reverseSale(state, Math.abs(input.quantity), input.unitCostMinor);

    case 'purchase_cancellation':
      return reversePurchase(state, Math.abs(input.quantity), input.unitCostMinor);

    case 'adjustment_in':
      return applyQuantityAdjustment(state, Math.abs(input.quantity));

    case 'adjustment_out':
      return applyQuantityAdjustment(state, -Math.abs(input.quantity));

    default:
      throw new Error(`Unsupported stock movement type for ${productName}.`);
  }
}

/**
 * Reconcile the product projection against the movement ledger.
 *
 * Returns the difference for each product so a scheduled job can alert on
 * any unexplained discrepancy.
 */
export async function reconcileStock(businessId: string): Promise<
  Array<{ productId: string; name: string; quantityDifference: number; valueDifferenceMinor: number }>
> {
  const products = await ProductModel.find({ businessId })
    .select('name stockQuantity inventoryValueMinor')
    .lean<Array<{ _id: unknown; name: string; stockQuantity: number; inventoryValueMinor: number }>>();

  const discrepancies: Array<{
    productId: string;
    name: string;
    quantityDifference: number;
    valueDifferenceMinor: number;
  }> = [];

  for (const product of products) {
    const movements = await StockMovementModel.find({ businessId, productId: product._id })
      .select('quantity valueInMinor valueOutMinor')
      .lean<Array<{ quantity: number; valueInMinor: number; valueOutMinor: number }>>();

    const ledgerQuantity = movements.reduce((total, movement) => total + movement.quantity, 0);
    const ledgerValue = movements.reduce(
      (total, movement) => total + movement.valueInMinor - movement.valueOutMinor,
      0,
    );

    const quantityDifference = product.stockQuantity - ledgerQuantity;
    const valueDifferenceMinor = product.inventoryValueMinor - ledgerValue;

    if (quantityDifference !== 0 || valueDifferenceMinor !== 0) {
      discrepancies.push({
        productId: String(product._id),
        name: product.name,
        quantityDifference,
        valueDifferenceMinor,
      });
    }
  }

  return discrepancies;
}
