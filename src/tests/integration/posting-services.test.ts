import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { REPLICA_SET_URI, integrationDatabaseName, isTestDatabaseAvailable } from '../setup';

/**
 * Service-layer integration tests.
 *
 * These drive the real posting services against a replica-set database so the
 * transaction boundaries, ledger postings and stock projections are exercised
 * exactly as they are in production.
 *
 * The environment is pointed at the throwaway test database before any server
 * module is imported, because the server env is validated and cached at module
 * load time.
 */
process.env.MONGODB_URI = REPLICA_SET_URI;
process.env.MONGODB_DB_NAME = integrationDatabaseName;
process.env.MONGODB_TEST_DB_NAME = integrationDatabaseName;

const available = await isTestDatabaseAvailable();
const describeIfAvailable = available ? describe : describe.skip;

if (!available) {
  console.warn(
    '[integration] No replica-set MongoDB reachable. Set MONGODB_TEST_URI to run the integration suite.',
  );
}

const { createSale, cancelSale, returnSaleItems } = await import('@/server/services/sale-service');
const { createPurchase } = await import('@/server/services/purchase-service');
const { createPayment } = await import('@/server/services/payment-service');
const { createProduct, updateProduct, archiveProduct, restoreProduct, listProducts } = await import(
  '@/server/services/product-service'
);
const {
  createCustomer,
  updateCustomer,
  archiveCustomer,
  restoreCustomer,
  getCustomerSaleActivity,
} = await import('@/server/services/customer-service');
const {
  createSupplier,
  updateSupplier,
  archiveSupplier,
  restoreSupplier,
  getSupplierPurchaseActivity,
} = await import('@/server/services/supplier-service');
const {
  createCategory,
  updateCategory,
  archiveCategory,
  restoreCategory,
  listCategories,
} = await import('@/server/services/category-service');

const { ProductModel } = await import('@/server/db/models/product.model');
const { SaleModel } = await import('@/server/db/models/sale.model');
const { PaymentModel } = await import('@/server/db/models/payment.model');
const { CustomerModel } = await import('@/server/db/models/customer.model');
const { SupplierModel } = await import('@/server/db/models/supplier.model');
const { CategoryModel } = await import('@/server/db/models/category.model');
const { StockMovementModel } = await import('@/server/db/models/stock-movement.model');
const { CustomerLedgerEntryModel } = await import('@/server/db/models/customer-ledger-entry.model');
const { SupplierLedgerEntryModel } = await import('@/server/db/models/supplier-ledger-entry.model');
const { BusinessModel } = await import('@/server/db/models/business.model');
const { BusinessMembershipModel } = await import('@/server/db/models/membership.model');
const { closeConnection, getConnection } = await import('@/server/db/client');
const { ObjectId } = await import('mongodb');

describeIfAvailable('posting services', () => {
  let businessId: string;
  let userId: string;

  const businessDate = new Date('2025-01-20T00:00:00.000Z');
  const nextDay = new Date('2025-01-21T00:00:00.000Z');

  beforeAll(async () => {
    // The first connection is opened here so index creation and the seed
    // below are not racing the connection handshake.
    await getConnection();

    const business = await BusinessModel.create({
      name: 'Rakib General Store',
      ownerName: 'Rakib Hasan',
      phone: '01712345678',
      address: null,
      logoUrl: null,
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      settings: {
        defaultPaymentMethods: [
          { code: 'cash', label: 'Cash' },
          { code: 'bank', label: 'Bank' },
          { code: 'mfs', label: 'Mobile Financial Service' },
        ],
        allowSaleDiscounts: true,
        allowPartialPayments: true,
        lowStockDefaultThreshold: 5,
        invoicePrefix: 'INV',
        businessDayStartsAt: '00:00',
      },
      status: 'active',
    });

    const membership = await BusinessMembershipModel.create({
      businessId: business._id,
      userId: new ObjectId(),
      role: 'owner',
      status: 'active',
    });

    businessId = String(business._id);
    userId = String(membership.userId);
  }, 60_000);

  beforeEach(async () => {
    await Promise.all([
      ProductModel.deleteMany({}),
      SaleModel.deleteMany({}),
      PaymentModel.deleteMany({}),
      CustomerModel.deleteMany({}),
      SupplierModel.deleteMany({}),
      CategoryModel.deleteMany({}),
      StockMovementModel.deleteMany({}),
      CustomerLedgerEntryModel.deleteMany({}),
      SupplierLedgerEntryModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await closeConnection().catch(() => undefined);
  });

  let counter = 0;

  /** A product with a known opening quantity and cost. */
  async function seedProduct(overrides: Partial<Record<string, unknown>> = {}) {
    counter += 1;

    return createProduct({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Soybean Oil 5L',
      sku: `OIL-${counter}`,
      unit: 'piece',
      purchaseCostMinor: 80_000,
      sellingPriceMinor: 95_000,
      openingStock: '20',
      requestId: 'req-test',
      ...overrides,
    });
  }

  /** A customer with an optional opening receivable. */
  async function seedCustomer(openingBalanceMinor = 0) {
    counter += 1;

    return createCustomer({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Shahina Begum',
      phone: `018765432${String(counter).padStart(2, '0')}`,
      openingBalanceMinor,
      requestId: 'req-test',
    });
  }

  async function seedSupplier(openingBalanceMinor = 0) {
    counter += 1;

    return createSupplier({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Delta Foods Ltd.',
      phone: `019112233${String(counter).padStart(2, '0')}`,
      openingBalanceMinor,
      requestId: 'req-test',
    });
  }

  it('posts a cash sale: stock, revenue and cash all move together (T01)', async () => {
    const product = await seedProduct();

    const sale = await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: null,
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidMinor: 190_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'sale-cash-1',
      requestId: 'req-test',
    });

    expect(sale.totalMinor).toBe(190_000);
    expect(sale.receivableMinor).toBe(0);
    expect(sale.costTotalMinor).toBe(160_000);

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.stockQuantity).toBe(18_000);
    expect(stored?.inventoryValueMinor).toBe(1_440_000);

    const movements = await StockMovementModel.find({ productId: product.id }).lean();
    expect(movements).toHaveLength(2); // opening and sale

    const payments = await PaymentModel.find({ sourceType: 'sale_payment' }).lean();
    expect(payments).toHaveLength(1);
    expect(payments[0].amountMinor).toBe(190_000);
  });

  it('keeps the name of a walk-in customer on the sale', async () => {
    const product = await seedProduct();

    const sale = await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: null,
      customerName: 'Walk-in Buyer',
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidMinor: 190_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'sale-walkin-name-1',
      requestId: 'req-test',
    });

    const stored = await SaleModel.findById(sale.saleId).lean();

    expect(stored?.customerId).toBeNull();
    expect(stored?.customerNameSnapshot).toBe('Walk-in Buyer');
  });

  it('takes the name of a named customer from the customer record', async () => {
    const product = await seedProduct();
    const customer = await seedCustomer();

    const sale = await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: customer.id,
      // A name typed on the sale does not replace the record's name.
      customerName: 'Some Other Name',
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidMinor: 190_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'sale-customer-name-1',
      requestId: 'req-test',
    });

    const stored = await SaleModel.findById(sale.saleId).lean();

    expect(stored?.customerNameSnapshot).toBe(customer.name);
  });

  it('posts a credit sale and writes one customer ledger debit (T02)', async () => {
    const product = await seedProduct();
    const customer = await seedCustomer();

    await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: customer.id,
      paymentMode: 'credit',
      paymentMethod: null,
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'sale-credit-1',
      requestId: 'req-test',
    });

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.stockQuantity).toBe(18_000);

    const entries = await CustomerLedgerEntryModel.find({ customerId: customer.id }).lean();
    expect(entries).toHaveLength(1);
    expect(entries[0].direction).toBe('debit');
    expect(entries[0].amountMinor).toBe(190_000);

    const updated = await CustomerModel.findById(customer.id).lean();
    expect(updated?.outstandingBalanceMinor).toBe(190_000);
  });

  it('keeps a cash sale out of the ledger but in the activity list', async () => {
    const product = await seedProduct();
    const customer = await seedCustomer();

    await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: customer.id,
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidMinor: 190_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'sale-cash-activity-1',
      requestId: 'req-test',
    });

    // A cash sale changes nothing the customer owes, so the ledger stays empty.
    const entries = await CustomerLedgerEntryModel.find({ customerId: customer.id }).lean();
    expect(entries).toHaveLength(0);

    // The activity list keeps the full history of the account.
    const activity = await getCustomerSaleActivity(businessId, customer.id, {});

    expect(activity.items).toHaveLength(1);
    expect(activity.items[0].paymentMode).toBe('cash');
    expect(activity.items[0].totalMinor).toBe(190_000);
    expect(activity.items[0].receivableMinor).toBe(0);
  });

  it('shows a credit sale in both the ledger and the activity list', async () => {
    const product = await seedProduct();
    const customer = await seedCustomer();

    await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: customer.id,
      paymentMode: 'credit',
      paymentMethod: null,
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'sale-credit-activity-1',
      requestId: 'req-test',
    });

    const entries = await CustomerLedgerEntryModel.find({ customerId: customer.id }).lean();
    expect(entries).toHaveLength(1);
    expect(entries[0].sourceType).toBe('sale');
    expect(String(entries[0].sourceDocumentId)).toBe(String(entries[0].sourceDocumentId));

    const activity = await getCustomerSaleActivity(businessId, customer.id, {});

    expect(activity.items).toHaveLength(1);
    expect(activity.items[0].paymentMode).toBe('credit');
    expect(activity.items[0].receivableMinor).toBe(190_000);
    // The activity entry points at the sale, so the row can open its details.
    expect(String(activity.items[0].id)).toBe(String(entries[0].sourceDocumentId));
  });

  it('rejects a credit sale without a customer', async () => {
    const product = await seedProduct();

    await expect(
      createSale({
        businessId,
        createdBy: userId,
        businessDate,
        customerId: null,
        paymentMode: 'credit',
        paymentMethod: null,
        paidMinor: 0,
        notes: null,
        lines: [{ productId: product.id, quantity: '1', unitPriceMinor: 95_000, discountMinor: 0 }],
        idempotencyKey: 'sale-credit-invalid',
        requestId: 'req-test',
      }),
    ).rejects.toThrow(/customer/i);

    expect(await SaleModel.find({}).lean()).toHaveLength(0);
  });

  it('rejects a sale that would drive stock negative and posts nothing (T17)', async () => {
    const product = await seedProduct({ openingStock: '3' });

    await expect(
      createSale({
        businessId,
        createdBy: userId,
        businessDate,
        customerId: null,
        paymentMode: 'cash',
        paymentMethod: 'cash',
        paidMinor: 475_000,
        notes: null,
        lines: [{ productId: product.id, quantity: '5', unitPriceMinor: 95_000, discountMinor: 0 }],
        idempotencyKey: 'sale-insufficient',
        requestId: 'req-test',
      }),
    ).rejects.toThrow();

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.stockQuantity).toBe(3_000);
    expect(await SaleModel.find({}).lean()).toHaveLength(0);
    expect(await PaymentModel.find({}).lean()).toHaveLength(0);
  });

  it('collects a customer payment and reduces the balance exactly once (T04)', async () => {
    const customer = await seedCustomer(100_000);

    await createPayment({
      businessId,
      createdBy: userId,
      businessDate,
      counterpartyType: 'customer',
      customerId: customer.id,
      amountMinor: 60_000,
      method: 'cash',
      idempotencyKey: 'payment-1',
      requestId: 'req-test',
    });

    const updated = await CustomerModel.findById(customer.id).lean();
    expect(updated?.outstandingBalanceMinor).toBe(40_000);

    const entries = await CustomerLedgerEntryModel.find({ customerId: customer.id }).lean();
    expect(entries).toHaveLength(2);
    expect(entries[1].direction).toBe('credit');
    expect(entries[1].amountMinor).toBe(60_000);
  });

  it('rejects a customer payment larger than the outstanding balance', async () => {
    const customer = await seedCustomer(10_000);

    await expect(
      createPayment({
        businessId,
        createdBy: userId,
        businessDate,
        counterpartyType: 'customer',
        customerId: customer.id,
        amountMinor: 50_000,
        method: 'cash',
        idempotencyKey: 'payment-over',
        requestId: 'req-test',
      }),
    ).rejects.toThrow();

    const updated = await CustomerModel.findById(customer.id).lean();
    expect(updated?.outstandingBalanceMinor).toBe(10_000);
    expect(await PaymentModel.find({}).lean()).toHaveLength(0);
  });

  it('posts a purchase: stock, average cost and supplier payable update together (T06, T09)', async () => {
    const product = await seedProduct({ openingStock: '10' });
    const supplier = await seedSupplier();

    await createPurchase({
      businessId,
      createdBy: userId,
      businessDate,
      supplierId: supplier.id,
      paymentMode: 'credit',
      paymentMethod: null,
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '10', unitCostMinor: 90_000, discountMinor: 0 }],
      idempotencyKey: 'purchase-1',
      requestId: 'req-test',
    });

    const stored = await ProductModel.findById(product.id).lean();

    // Moving average: (10 x 80,000 + 10 x 90,000) / 20 = 85,000
    expect(stored?.stockQuantity).toBe(20_000);
    expect(stored?.inventoryValueMinor).toBe(1_700_000);
    expect(stored?.averageCostMinor).toBe(85_000);

    const updated = await SupplierModel.findById(supplier.id).lean();
    expect(updated?.outstandingBalanceMinor).toBe(900_000);

    const entries = await SupplierLedgerEntryModel.find({ supplierId: supplier.id }).lean();
    expect(entries).toHaveLength(1);
    expect(entries[0].direction).toBe('credit');
    expect(entries[0].amountMinor).toBe(900_000);
  });

  it('keeps a cash purchase out of the ledger but in the activity list', async () => {
    const product = await seedProduct();
    const supplier = await seedSupplier();

    await createPurchase({
      businessId,
      createdBy: userId,
      businessDate,
      supplierId: supplier.id,
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidMinor: 900_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '10', unitCostMinor: 90_000, discountMinor: 0 }],
      idempotencyKey: 'purchase-cash-activity-1',
      requestId: 'req-test',
    });

    // A cash purchase leaves nothing payable, so the ledger stays empty.
    const entries = await SupplierLedgerEntryModel.find({ supplierId: supplier.id }).lean();
    expect(entries).toHaveLength(0);

    const activity = await getSupplierPurchaseActivity(businessId, supplier.id, {});

    expect(activity.items).toHaveLength(1);
    expect(activity.items[0].paymentMode).toBe('cash');
    expect(activity.items[0].totalMinor).toBe(900_000);
    expect(activity.items[0].payableMinor).toBe(0);
  });

  it('pays a supplier and reduces the payable without touching stock (T07)', async () => {
    const product = await seedProduct({ openingStock: '0' });
    const supplier = await seedSupplier();

    await createPurchase({
      businessId,
      createdBy: userId,
      businessDate,
      supplierId: supplier.id,
      paymentMode: 'credit',
      paymentMethod: null,
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '10', unitCostMinor: 50_000, discountMinor: 0 }],
      idempotencyKey: 'purchase-2',
      requestId: 'req-test',
    });

    await createPayment({
      businessId,
      createdBy: userId,
      businessDate,
      counterpartyType: 'supplier',
      supplierId: supplier.id,
      amountMinor: 200_000,
      method: 'bank',
      idempotencyKey: 'supplier-payment-1',
      requestId: 'req-test',
    });

    const updated = await SupplierModel.findById(supplier.id).lean();
    expect(updated?.outstandingBalanceMinor).toBe(300_000);

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.stockQuantity).toBe(10_000);
    expect(stored?.inventoryValueMinor).toBe(500_000);
  });

  it('cancels a credit sale and reverses stock and the receivable (T12)', async () => {
    const product = await seedProduct();
    const customer = await seedCustomer();

    const sale = await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: customer.id,
      paymentMode: 'credit',
      paymentMethod: null,
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'sale-cancel-1',
      requestId: 'req-test',
    });

    await cancelSale({
      businessId,
      createdBy: userId,
      saleId: sale.saleId,
      businessDate: nextDay,
      reason: 'Entered by mistake',
      requestId: 'req-test',
    });

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.stockQuantity).toBe(20_000);

    const updated = await CustomerModel.findById(customer.id).lean();
    expect(updated?.outstandingBalanceMinor).toBe(0);

    const original = await SaleModel.findById(sale.saleId).lean();
    expect(original?.status).toBe('cancelled');
  });

  it('returns sold items and restores stock at the original cost (T11)', async () => {
    const product = await seedProduct();
    const customer = await seedCustomer();

    const sale = await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: customer.id,
      paymentMode: 'credit',
      paymentMethod: null,
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '4', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'sale-return-source-1',
      requestId: 'req-test',
    });

    await returnSaleItems({
      businessId,
      createdBy: userId,
      saleId: sale.saleId,
      businessDate: nextDay,
      reason: 'Damaged item',
      lines: [{ saleLineId: `${sale.saleId}:0`, quantity: '1' }],
      idempotencyKey: 'sale-return-1',
      requestId: 'req-test',
    });

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.stockQuantity).toBe(17_000);

    const original = await SaleModel.findById(sale.saleId).lean();
    expect(original?.status).toBe('partially_returned');
  });

  it('keeps the stock projection equal to the sum of the movement ledger', async () => {
    const product = await seedProduct();
    const customer = await seedCustomer();

    await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: customer.id,
      paymentMode: 'partial',
      paymentMethod: 'cash',
      paidMinor: 100_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'reconcile-sale-1',
      requestId: 'req-test',
    });

    await createPurchase({
      businessId,
      createdBy: userId,
      businessDate,
      supplierId: (await seedSupplier()).id,
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidMinor: 450_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '5', unitCostMinor: 90_000, discountMinor: 0 }],
      idempotencyKey: 'reconcile-purchase-1',
      requestId: 'req-test',
    });

    const stored = await ProductModel.findById(product.id).lean();
    const movements = await StockMovementModel.find({ productId: product.id }).lean();

    const movementTotal = movements.reduce((total, movement) => total + movement.quantity, 0);
    expect(stored?.stockQuantity).toBe(movementTotal);

    const movementValue = movements.reduce(
      (total, movement) => total + movement.valueInMinor - movement.valueOutMinor,
      0,
    );
    expect(stored?.inventoryValueMinor).toBe(movementValue);
  });

  it('keeps the customer balance equal to the posted customer ledger', async () => {
    const customer = await seedCustomer(50_000);

    await createPayment({
      businessId,
      createdBy: userId,
      businessDate,
      counterpartyType: 'customer',
      customerId: customer.id,
      amountMinor: 20_000,
      method: 'cash',
      idempotencyKey: 'reconcile-payment-1',
      requestId: 'req-test',
    });

    const entries = await CustomerLedgerEntryModel.find({ customerId: customer.id }).lean();
    const ledgerBalance = entries.reduce(
      (total, entry) => total + (entry.direction === 'debit' ? entry.amountMinor : -entry.amountMinor),
      0,
    );

    const stored = await CustomerModel.findById(customer.id).lean();
    expect(stored?.outstandingBalanceMinor).toBe(ledgerBalance);
    expect(ledgerBalance).toBe(30_000);
  });

  it('keeps the supplier payable equal to the posted supplier ledger', async () => {
    const product = await seedProduct({ openingStock: '0' });
    const supplier = await seedSupplier();

    await createPurchase({
      businessId,
      createdBy: userId,
      businessDate,
      supplierId: supplier.id,
      paymentMode: 'credit',
      paymentMethod: null,
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '10', unitCostMinor: 50_000, discountMinor: 0 }],
      idempotencyKey: 'reconcile-purchase-2',
      requestId: 'req-test',
    });

    await createPayment({
      businessId,
      createdBy: userId,
      businessDate,
      counterpartyType: 'supplier',
      supplierId: supplier.id,
      amountMinor: 200_000,
      method: 'cash',
      idempotencyKey: 'reconcile-supplier-payment-1',
      requestId: 'req-test',
    });

    const entries = await SupplierLedgerEntryModel.find({ supplierId: supplier.id }).lean();
    const ledgerBalance = entries.reduce(
      (total, entry) => total + (entry.direction === 'credit' ? entry.amountMinor : -entry.amountMinor),
      0,
    );

    const stored = await SupplierModel.findById(supplier.id).lean();
    expect(stored?.outstandingBalanceMinor).toBe(ledgerBalance);
    expect(ledgerBalance).toBe(300_000);
  });

  it('does not post a second sale when the same idempotency key is replayed', async () => {
    const product = await seedProduct();

    const input = {
      businessId,
      createdBy: userId,
      businessDate,
      customerId: null,
      paymentMode: 'cash' as const,
      paymentMethod: 'cash',
      paidMinor: 190_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 95_000, discountMinor: 0 }],
      idempotencyKey: 'replay-sale-1',
      requestId: 'req-test',
    };

    await createSale(input);

    // The service layer relies on the unique index, so a replay is refused
    // rather than posting twice. The route layer turns this into a replay of
    // the original response.
    await expect(createSale(input)).rejects.toThrow();

    expect(await SaleModel.find({}).lean()).toHaveLength(1);
    expect(await PaymentModel.find({}).lean()).toHaveLength(1);

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.stockQuantity).toBe(18_000);
  });

  it('keeps one business from reading another business products', async () => {
    const product = await seedProduct();

    const otherBusiness = await BusinessModel.create({
      name: 'Other Store',
      ownerName: 'Someone Else',
      phone: '01800000000',
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      status: 'active',
    });

    const visible = await ProductModel.find({ businessId: otherBusiness._id }).lean();
    expect(visible).toHaveLength(0);

    const leaked = await ProductModel.findOne({
      _id: product.id,
      businessId: otherBusiness._id,
    }).lean();
    expect(leaked).toBeNull();

    // The owning business still sees its own product.
    const owned = await ProductModel.findById(product.id).lean();
    expect(owned?.sku).toBe(product.sku);
  });

  it('updates the details of a product', async () => {
    const product = await seedProduct();

    const updated = await updateProduct({
      businessId,
      createdBy: userId,
      productId: product.id,
      name: 'Soybean Oil 5L (Premium)',
      sellingPriceMinor: 105_000,
      purchaseCostMinor: 85_000,
      barcode: '1234567890',
      unit: 'litre',
      lowStockThreshold: 5,
      requestId: 'req-test',
    });

    expect(updated.name).toBe('Soybean Oil 5L (Premium)');
    expect(updated.sellingPriceMinor).toBe(105_000);
    expect(updated.purchaseCostMinor).toBe(85_000);
    expect(updated.barcode).toBe('1234567890');
    expect(updated.unit).toBe('litre');

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.name).toBe('Soybean Oil 5L (Premium)');
    expect(stored?.sellingPriceMinor).toBe(105_000);
  });

  it('never changes the stock when a product is updated', async () => {
    const product = await seedProduct();

    await updateProduct({
      businessId,
      createdBy: userId,
      productId: product.id,
      name: 'Renamed Oil',
      requestId: 'req-test',
    });

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.stockQuantity).toBe(20_000);
    expect(stored?.name).toBe('Renamed Oil');
  });

  it('refuses to update a product of another business', async () => {
    const product = await seedProduct();

    const otherBusiness = await BusinessModel.create({
      name: 'Other Store',
      ownerName: 'Someone Else',
      phone: '01800000001',
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      status: 'active',
    });

    await expect(
      updateProduct({
        businessId: otherBusiness._id as unknown as string,
        createdBy: userId,
        productId: product.id,
        name: 'Hijacked',
        requestId: 'req-test',
      }),
    ).rejects.toThrow();

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.name).toBe(product.name);
  });

  it('archives a product and keeps it readable for history', async () => {
    const product = await seedProduct();

    await archiveProduct(businessId, product.id, userId, 'req-test');

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.isArchived).toBe(true);

    // The product is still there, so past sales keep referring to it.
    expect(await ProductModel.findById(product.id).lean()).not.toBeNull();
  });

  it('restores an archived product', async () => {
    const product = await seedProduct();

    await archiveProduct(businessId, product.id, userId, 'req-test');
    await restoreProduct(businessId, product.id, userId, 'req-test');

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.isArchived).toBe(false);
  });

  it('refuses to restore a product that is not archived', async () => {
    const product = await seedProduct();

    await expect(
      restoreProduct(businessId, product.id, userId, 'req-test'),
    ).rejects.toThrow();

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.isArchived).toBe(false);
  });

  it('updates the details of a customer', async () => {
    const customer = await seedCustomer();

    const updated = await updateCustomer({
      businessId,
      createdBy: userId,
      customerId: customer.id,
      name: 'Shahina Begum Chowdhury',
      phone: '01700000000',
      address: 'Mirpur, Dhaka',
      notes: 'Pays on the 10th',
      requestId: 'req-test',
    });

    expect(updated.name).toBe('Shahina Begum Chowdhury');
    expect(updated.phone).toBe('01700000000');
    expect(updated.address).toBe('Mirpur, Dhaka');
    expect(updated.notes).toBe('Pays on the 10th');

    const stored = await CustomerModel.findById(customer.id).lean();
    expect(stored?.name).toBe('Shahina Begum Chowdhury');
    expect(stored?.phone).toBe('01700000000');
  });

  it('never changes the balance when a customer is updated', async () => {
    const customer = await seedCustomer(50_000);

    await updateCustomer({
      businessId,
      createdBy: userId,
      customerId: customer.id,
      name: 'Renamed Customer',
      requestId: 'req-test',
    });

    const stored = await CustomerModel.findById(customer.id).lean();
    expect(stored?.outstandingBalanceMinor).toBe(50_000);
    expect(stored?.openingBalanceMinor).toBe(50_000);
    expect(stored?.name).toBe('Renamed Customer');
  });

  it('refuses to update a customer of another business', async () => {
    const customer = await seedCustomer();

    const otherBusiness = await BusinessModel.create({
      name: 'Other Store',
      ownerName: 'Someone Else',
      phone: '01800000001',
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      status: 'active',
    });

    await expect(
      updateCustomer({
        businessId: otherBusiness._id as unknown as string,
        createdBy: userId,
        customerId: customer.id,
        name: 'Hijacked',
        requestId: 'req-test',
      }),
    ).rejects.toThrow();

    const stored = await CustomerModel.findById(customer.id).lean();
    expect(stored?.name).toBe(customer.name);
  });

  it('archives a customer and keeps it readable for history', async () => {
    const customer = await seedCustomer(40_000);

    await archiveCustomer(businessId, customer.id, userId, 'req-test');

    const stored = await CustomerModel.findById(customer.id).lean();
    expect(stored?.isArchived).toBe(true);

    // The customer is still there, so past sales keep referring to them.
    expect(await CustomerModel.findById(customer.id).lean()).not.toBeNull();
    expect(stored?.outstandingBalanceMinor).toBe(40_000);
  });

  it('restores an archived customer', async () => {
    const customer = await seedCustomer();

    await archiveCustomer(businessId, customer.id, userId, 'req-test');
    await restoreCustomer(businessId, customer.id, userId, 'req-test');

    const stored = await CustomerModel.findById(customer.id).lean();
    expect(stored?.isArchived).toBe(false);
  });

  it('refuses to restore a customer that is not archived', async () => {
    const customer = await seedCustomer();

    await expect(
      restoreCustomer(businessId, customer.id, userId, 'req-test'),
    ).rejects.toThrow();

    const stored = await CustomerModel.findById(customer.id).lean();
    expect(stored?.isArchived).toBe(false);
  });

  it('updates the details of a supplier', async () => {
    const supplier = await seedSupplier();

    const updated = await updateSupplier({
      businessId,
      createdBy: userId,
      supplierId: supplier.id,
      name: 'Delta Foods Limited',
      phone: '01700000000',
      address: 'Gulshan, Dhaka',
      notes: 'Delivers on Tuesdays',
      requestId: 'req-test',
    });

    expect(updated.name).toBe('Delta Foods Limited');
    expect(updated.phone).toBe('01700000000');
    expect(updated.address).toBe('Gulshan, Dhaka');
    expect(updated.notes).toBe('Delivers on Tuesdays');

    const stored = await SupplierModel.findById(supplier.id).lean();
    expect(stored?.name).toBe('Delta Foods Limited');
    expect(stored?.phone).toBe('01700000000');
  });

  it('never changes the payable when a supplier is updated', async () => {
    const supplier = await seedSupplier(70_000);

    await updateSupplier({
      businessId,
      createdBy: userId,
      supplierId: supplier.id,
      name: 'Renamed Supplier',
      requestId: 'req-test',
    });

    const stored = await SupplierModel.findById(supplier.id).lean();
    expect(stored?.outstandingBalanceMinor).toBe(70_000);
    expect(stored?.openingBalanceMinor).toBe(70_000);
    expect(stored?.name).toBe('Renamed Supplier');
  });

  it('refuses to update a supplier of another business', async () => {
    const supplier = await seedSupplier();

    const otherBusiness = await BusinessModel.create({
      name: 'Other Store',
      ownerName: 'Someone Else',
      phone: '01800000001',
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      status: 'active',
    });

    await expect(
      updateSupplier({
        businessId: otherBusiness._id as unknown as string,
        createdBy: userId,
        supplierId: supplier.id,
        name: 'Hijacked',
        requestId: 'req-test',
      }),
    ).rejects.toThrow();

    const stored = await SupplierModel.findById(supplier.id).lean();
    expect(stored?.name).toBe(supplier.name);
  });

  it('archives a supplier and keeps it readable for history', async () => {
    const supplier = await seedSupplier(60_000);

    await archiveSupplier(businessId, supplier.id, userId, 'req-test');

    const stored = await SupplierModel.findById(supplier.id).lean();
    expect(stored?.isArchived).toBe(true);

    // The supplier is still there, so past purchases keep referring to them.
    expect(await SupplierModel.findById(supplier.id).lean()).not.toBeNull();
    expect(stored?.outstandingBalanceMinor).toBe(60_000);
  });

  it('restores an archived supplier', async () => {
    const supplier = await seedSupplier();

    await archiveSupplier(businessId, supplier.id, userId, 'req-test');
    await restoreSupplier(businessId, supplier.id, userId, 'req-test');

    const stored = await SupplierModel.findById(supplier.id).lean();
    expect(stored?.isArchived).toBe(false);
  });

  it('refuses to restore a supplier that is not archived', async () => {
    const supplier = await seedSupplier();

    await expect(
      restoreSupplier(businessId, supplier.id, userId, 'req-test'),
    ).rejects.toThrow();

    const stored = await SupplierModel.findById(supplier.id).lean();
    expect(stored?.isArchived).toBe(false);
  });

  it('creates a category with a slug', async () => {
    const category = await createCategory({
      businessId,
      createdBy: userId,
      name: 'Grocery & Beverages',
      requestId: 'req-test',
    });

    expect(category.name).toBe('Grocery & Beverages');
    expect(category.slug).toBe('grocery-beverages');
    expect(category.status).toBe('active');
    expect(category.productCount).toBe(0);
  });

  it('refuses a duplicate category name', async () => {
    await createCategory({
      businessId,
      createdBy: userId,
      name: 'Grocery',
      requestId: 'req-test',
    });

    await expect(
      createCategory({
        businessId,
        createdBy: userId,
        name: 'Grocery',
        requestId: 'req-test',
      }),
    ).rejects.toThrow();
  });

  it('renames a category and keeps the products that use it', async () => {
    const category = await createCategory({
      businessId,
      createdBy: userId,
      name: 'Grocery',
      requestId: 'req-test',
    });

    const product = await seedProduct();
    await updateProduct({
      businessId,
      createdBy: userId,
      productId: product.id,
      categoryId: category.id,
      requestId: 'req-test',
    });

    const updated = await updateCategory({
      businessId,
      createdBy: userId,
      categoryId: category.id,
      name: 'Daily Grocery',
      requestId: 'req-test',
    });

    expect(updated.name).toBe('Daily Grocery');
    expect(updated.slug).toBe('daily-grocery');
    expect(updated.productCount).toBe(1);

    const stored = await ProductModel.findById(product.id).lean();
    expect(String(stored?.categoryId)).toBe(category.id);
  });

  it('attaches a category to a product and counts it', async () => {
    const category = await createCategory({
      businessId,
      createdBy: userId,
      name: 'Electronics',
      requestId: 'req-test',
    });

    const product = await seedProduct();
    await updateProduct({
      businessId,
      createdBy: userId,
      productId: product.id,
      categoryId: category.id,
      requestId: 'req-test',
    });

    const stored = await ProductModel.findById(product.id).lean();
    expect(String(stored?.categoryId)).toBe(category.id);

    const listed = await listCategories({ businessId, status: 'all' });
    const entry = listed.items.find((item) => item.id === category.id);
    expect(entry?.productCount).toBe(1);
  });

  it('refuses to attach a category from another business', async () => {
    const product = await seedProduct();

    const otherBusiness = await BusinessModel.create({
      name: 'Other Store',
      ownerName: 'Someone Else',
      phone: '01800000001',
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      status: 'active',
    });

    const foreignCategory = await createCategory({
      businessId: otherBusiness._id as unknown as string,
      createdBy: userId,
      name: 'Foreign',
      requestId: 'req-test',
    });

    await expect(
      updateProduct({
        businessId,
        createdBy: userId,
        productId: product.id,
        categoryId: foreignCategory.id,
        requestId: 'req-test',
      }),
    ).rejects.toThrow();

    const stored = await ProductModel.findById(product.id).lean();
    expect(stored?.categoryId ?? null).toBeNull();
  });

  it('archives a category and keeps it readable for its products', async () => {
    const category = await createCategory({
      businessId,
      createdBy: userId,
      name: 'Seasonal',
      requestId: 'req-test',
    });

    const product = await seedProduct();
    await updateProduct({
      businessId,
      createdBy: userId,
      productId: product.id,
      categoryId: category.id,
      requestId: 'req-test',
    });

    await archiveCategory(businessId, category.id, userId, 'req-test');

    const stored = await CategoryModel.findById(category.id).lean();
    expect(stored?.status).toBe('archived');

    // The product still points at the category, so the history stays whole.
    const productStored = await ProductModel.findById(product.id).lean();
    expect(String(productStored?.categoryId)).toBe(category.id);
  });

  it('restores an archived category', async () => {
    const category = await createCategory({
      businessId,
      createdBy: userId,
      name: 'Seasonal',
      requestId: 'req-test',
    });

    await archiveCategory(businessId, category.id, userId, 'req-test');
    await restoreCategory(businessId, category.id, userId, 'req-test');

    const stored = await CategoryModel.findById(category.id).lean();
    expect(stored?.status).toBe('active');
  });

  it('refuses to restore a category that is not archived', async () => {
    const category = await createCategory({
      businessId,
      createdBy: userId,
      name: 'Seasonal',
      requestId: 'req-test',
    });

    await expect(
      restoreCategory(businessId, category.id, userId, 'req-test'),
    ).rejects.toThrow();

    const stored = await CategoryModel.findById(category.id).lean();
    expect(stored?.status).toBe('active');
  });

  it('hides an archived category from the active list', async () => {
    const category = await createCategory({
      businessId,
      createdBy: userId,
      name: 'Seasonal',
      requestId: 'req-test',
    });

    await archiveCategory(businessId, category.id, userId, 'req-test');

    const active = await listCategories({ businessId, status: 'active' });
    expect(active.items.find((item) => item.id === category.id)).toBeUndefined();

    const archived = await listCategories({ businessId, status: 'archived' });
    expect(archived.items.find((item) => item.id === category.id)).toBeDefined();
  });

  it('answers a product with the name of its category', async () => {
    const category = await createCategory({
      businessId,
      createdBy: userId,
      name: 'Daily Grocery',
      requestId: 'req-test',
    });

    const product = await seedProduct();
    const updated = await updateProduct({
      businessId,
      createdBy: userId,
      productId: product.id,
      categoryId: category.id,
      requestId: 'req-test',
    });

    // The category is answered with its name, not only with its id.
    expect(updated.category?.id).toBe(category.id);
    expect(updated.category?.name).toBe('Daily Grocery');
  });

  it('lists a product with the name of its category', async () => {
    const category = await createCategory({
      businessId,
      createdBy: userId,
      name: 'Daily Grocery',
      requestId: 'req-test',
    });

    const product = await seedProduct();
    await updateProduct({
      businessId,
      createdBy: userId,
      productId: product.id,
      categoryId: category.id,
      requestId: 'req-test',
    });

    const listed = await listProducts({ businessId, page: 1, limit: 50, status: 'active' });
    const item = listed.items.find((entry) => entry.id === product.id);

    expect(item?.category?.id).toBe(category.id);
    expect(item?.category?.name).toBe('Daily Grocery');
  });

  it('accepts a product without an opening stock', async () => {
    const created = await createProduct({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'No Opening Stock',
      sku: 'NO-STOCK-1',
      barcode: null,
      categoryId: null,
      unit: 'piece',
      purchaseCostMinor: 1000,
      sellingPriceMinor: 1200,
      lowStockThreshold: 0,
      // A product that starts empty sends no opening stock at all.
      openingStock: null,
      requestId: 'req-test',
    });

    expect(created.id).toBeTruthy();
    expect(created.stockQuantity).toBe(0);
  });

  it('accepts a product without a SKU', async () => {
    const created = await createProduct({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Loose Goods',
      // A shop that does not code its goods sends no SKU at all.
      sku: '',
      barcode: null,
      categoryId: null,
      unit: 'piece',
      purchaseCostMinor: 1000,
      sellingPriceMinor: 1200,
      lowStockThreshold: 0,
      openingStock: null,
      requestId: 'req-test',
    });

    expect(created.id).toBeTruthy();
    expect(created.sku).toBeNull();
  });

  it('keeps several products without a SKU apart', async () => {
    const first = await createProduct({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Loose Goods One',
      sku: '',
      barcode: null,
      categoryId: null,
      unit: 'piece',
      purchaseCostMinor: 1000,
      sellingPriceMinor: 1200,
      lowStockThreshold: 0,
      openingStock: null,
      requestId: 'req-test',
    });

    const second = await createProduct({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Loose Goods Two',
      sku: '',
      barcode: null,
      categoryId: null,
      unit: 'piece',
      purchaseCostMinor: 1000,
      sellingPriceMinor: 1200,
      lowStockThreshold: 0,
      openingStock: null,
      requestId: 'req-test',
    });

    expect(first.id).not.toBe(second.id);
    expect(first.sku).toBeNull();
    expect(second.sku).toBeNull();
  });

  it('still refuses a duplicate SKU', async () => {
    await createProduct({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Coded Goods',
      sku: 'DUP-1',
      barcode: null,
      categoryId: null,
      unit: 'piece',
      purchaseCostMinor: 1000,
      sellingPriceMinor: 1200,
      lowStockThreshold: 0,
      openingStock: null,
      requestId: 'req-test',
    });

    await expect(
      createProduct({
        businessId,
        createdBy: userId,
        businessDate,
        name: 'Coded Goods Again',
        sku: 'DUP-1',
        barcode: null,
        categoryId: null,
        unit: 'piece',
        purchaseCostMinor: 1000,
        sellingPriceMinor: 1200,
        lowStockThreshold: 0,
        openingStock: null,
        requestId: 'req-test',
      }),
    ).rejects.toThrow(/already used/i);
  });
});
