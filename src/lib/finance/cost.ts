import { QUANTITY_SCALE } from '@/lib/quantity';
import { roundHalfAwayFromZero } from '@/lib/money';

/**
 * Moving weighted average cost engine.
 *
 * All quantities are scaled integers (thousandths) and all money is integer
 * BDT poisha, so every calculation here is exact integer arithmetic. The
 * functions are pure and are the single source of truth for inventory
 * valuation, shared by services, dashboard, and reports.
 */

export interface InventoryState {
  /** Current stock quantity, scaled by QUANTITY_SCALE. */
  quantity: number;
  /** Current inventory value in BDT poisha. */
  valueMinor: number;
}

export interface CostResult extends InventoryState {
  /** Moving average unit cost in BDT poisha. */
  averageCostMinor: number;
}

export interface SaleCostResult extends CostResult {
  /** Cost of goods sold for the sold quantity, in BDT poisha. */
  cogsMinor: number;
  /** Cost charged to the sale line. */
  unitCostMinor: number;
}

/**
 * Moving average unit cost in BDT poisha.
 *
 * The quantity is stored scaled by 1000, so it is unscaled before dividing to
 * obtain a per-unit amount.
 */
export function averageUnitCost(quantity: number, valueMinor: number): number {
  if (quantity <= 0) {
    return 0;
  }

  return roundHalfAwayFromZero((valueMinor * QUANTITY_SCALE) / quantity);
}

/**
 * Value of a scaled quantity at a given unit cost, in BDT poisha.
 */
export function valueOfQuantity(quantity: number, unitCostMinor: number): number {
  return roundHalfAwayFromZero((unitCostMinor * quantity) / QUANTITY_SCALE);
}

/**
 * Apply a purchase (stock in) and recalculate the moving average cost.
 *
 * Q1 = Q0 + Qp, V1 = V0 + Vp, average = V1 / Q1
 */
export function applyPurchase(
  state: InventoryState,
  purchaseQuantity: number,
  purchaseValueMinor: number,
): CostResult {
  if (purchaseQuantity < 0) {
    throw new Error('Purchase quantity cannot be negative.');
  }

  if (purchaseValueMinor < 0) {
    throw new Error('Purchase value cannot be negative.');
  }

  const newQuantity = state.quantity + purchaseQuantity;
  const newValue = state.valueMinor + purchaseValueMinor;

  return {
    quantity: newQuantity,
    valueMinor: newValue,
    averageCostMinor: averageUnitCost(newQuantity, newValue),
  };
}

/**
 * Apply a sale (stock out) at the current moving average cost.
 *
 * COGS = Qs x average unit cost immediately before the sale.
 * The sale line records the unit cost used so a later cancellation can restore
 * exactly the same amount.
 */
export function applySale(state: InventoryState, saleQuantity: number): SaleCostResult {
  if (saleQuantity <= 0) {
    throw new Error('Sale quantity must be greater than zero.');
  }

  if (saleQuantity > state.quantity) {
    throw new Error('Sale quantity exceeds the available stock.');
  }

  const unitCostMinor = averageUnitCost(state.quantity, state.valueMinor);

  // Scale the quantity so the product stays in integer poisha.
  const cogsMinor = valueOfQuantity(saleQuantity, unitCostMinor);

  const newQuantity = state.quantity - saleQuantity;
  const newValue = state.valueMinor - cogsMinor;

  return {
    quantity: newQuantity,
    valueMinor: newValue,
    averageCostMinor: averageUnitCost(newQuantity, newValue),
    cogsMinor,
    unitCostMinor,
  };
}

/**
 * Restore stock for a sales return at the original sold cost.
 *
 * The original unit cost stored on the sale line is authoritative, so a return
 * restores exactly the inventory value that the original sale removed.
 */
export function applySalesReturn(
  state: InventoryState,
  returnQuantity: number,
  originalUnitCostMinor: number,
): CostResult {
  if (returnQuantity <= 0) {
    throw new Error('Return quantity must be greater than zero.');
  }

  if (originalUnitCostMinor < 0) {
    throw new Error('Original unit cost cannot be negative.');
  }

  const restoredValueMinor = valueOfQuantity(returnQuantity, originalUnitCostMinor);

  const newQuantity = state.quantity + returnQuantity;
  const newValue = state.valueMinor + restoredValueMinor;

  return {
    quantity: newQuantity,
    valueMinor: newValue,
    averageCostMinor: averageUnitCost(newQuantity, newValue),
  };
}

/**
 * Remove stock for a purchase return at the original purchase cost.
 *
 * The value removed is the original purchase cost of the returned units, which
 * reverses the purchase valuation exactly.
 */
export function applyPurchaseReturn(
  state: InventoryState,
  returnQuantity: number,
  originalUnitCostMinor: number,
): CostResult {
  if (returnQuantity <= 0) {
    throw new Error('Return quantity must be greater than zero.');
  }

  if (returnQuantity > state.quantity) {
    throw new Error('Return quantity exceeds the available stock.');
  }

  if (originalUnitCostMinor < 0) {
    throw new Error('Original unit cost cannot be negative.');
  }

  const removedValueMinor = valueOfQuantity(returnQuantity, originalUnitCostMinor);

  const newQuantity = state.quantity - returnQuantity;
  const newValue = state.valueMinor - removedValueMinor;

  return {
    quantity: newQuantity,
    valueMinor: newValue,
    averageCostMinor: averageUnitCost(newQuantity, newValue),
  };
}

/**
 * Apply a manual quantity-only stock adjustment.
 *
 * P0 adjustments never change the product cost, so the average unit cost is
 * preserved and the inventory value moves by quantity x current average cost.
 */
export function applyQuantityAdjustment(
  state: InventoryState,
  adjustmentQuantity: number,
): CostResult {
  if (adjustmentQuantity === 0) {
    throw new Error('Adjustment quantity cannot be zero.');
  }

  const averageCostMinor = averageUnitCost(state.quantity, state.valueMinor);

  const newQuantity = state.quantity + adjustmentQuantity;

  if (newQuantity < 0) {
    throw new Error('The adjustment would make the stock negative.');
  }

  const valueDeltaMinor = valueOfQuantity(adjustmentQuantity, averageCostMinor);
  const newValue = state.valueMinor + valueDeltaMinor;

  return {
    quantity: newQuantity,
    valueMinor: newValue,
    averageCostMinor: averageUnitCost(newQuantity, newValue),
  };
}

/**
 * Reverse a sale that is being cancelled.
 *
 * The original sale cost is restored into inventory rather than recalculating
 * historical cost as though the sale never happened.
 */
export function reverseSale(
  state: InventoryState,
  soldQuantity: number,
  originalUnitCostMinor: number,
): CostResult {
  if (soldQuantity <= 0) {
    throw new Error('Sold quantity must be greater than zero.');
  }

  if (originalUnitCostMinor < 0) {
    throw new Error('Original unit cost cannot be negative.');
  }

  const restoredValueMinor = valueOfQuantity(soldQuantity, originalUnitCostMinor);

  const newQuantity = state.quantity + soldQuantity;
  const newValue = state.valueMinor + restoredValueMinor;

  return {
    quantity: newQuantity,
    valueMinor: newValue,
    averageCostMinor: averageUnitCost(newQuantity, newValue),
  };
}

/**
 * Reverse a purchase that is being cancelled, removing the stock it added at
 * the original purchase cost.
 */
export function reversePurchase(
  state: InventoryState,
  purchasedQuantity: number,
  originalUnitCostMinor: number,
): CostResult {
  if (purchasedQuantity <= 0) {
    throw new Error('Purchased quantity must be greater than zero.');
  }

  if (purchasedQuantity > state.quantity) {
    throw new Error('Cannot reverse a purchase larger than the current stock.');
  }

  const removedValueMinor = valueOfQuantity(purchasedQuantity, originalUnitCostMinor);

  const newQuantity = state.quantity - purchasedQuantity;
  const newValue = state.valueMinor - removedValueMinor;

  return {
    quantity: newQuantity,
    valueMinor: newValue,
    averageCostMinor: averageUnitCost(newQuantity, newValue),
  };
}

/**
 * Estimated stock value for a product, from quantity x moving average cost.
 * Used by the dashboard and the current-stock report.
 */
export function estimateStockValue(quantity: number, averageCostMinor: number): number {
  return valueOfQuantity(quantity, averageCostMinor);
}
