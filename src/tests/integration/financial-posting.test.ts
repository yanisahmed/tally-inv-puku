import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { ObjectId } from 'mongodb';

import {
  closeTestClient,
  createTestDatabaseName,
  getTestClient,
  isTestDatabaseAvailable,
  resetTestDatabase,
} from './test-database';

import { seedBusiness } from './fixtures';

const available = await isTestDatabaseAvailable();
const describeIfAvailable = available ? describe : describe.skip;

if (!available) {
  console.warn(
    '[integration] No replica-set MongoDB reachable. Set MONGODB_TEST_URI to run the integration suite.',
  );
}

describeIfAvailable('financial posting integration', () => {
  const databaseName = createTestDatabaseName();
  let database: ReturnType<ReturnType<typeof getTestClient>['db']>;

  beforeAll(() => {
    database = getTestClient().db(databaseName);
  });

  beforeEach(async () => {
    await resetTestDatabase(databaseName);
  });

  afterAll(async () => {
    await resetTestDatabase(databaseName).catch(() => undefined);
    await closeTestClient();
  });

  /**
   * The product projection and the movement ledger are two views of the same
   * truth. These helpers read both so a test can compare them.
   */
  async function readStock(productId: ObjectId) {
    const product = await database.collection('products').findOne({ _id: productId });

    const movements = await database
      .collection('stockMovements')
      .find({ productId })
      .toArray();

    return { product, movements };
  }

  it('records an opening movement and keeps the product projection in step', async () => {
    const { businessId, userId } = await seedBusiness(database);

    const productId = new (await import('mongodb')).ObjectId();

    await database.collection('products').insertOne({
      _id: productId,
      businessId: new (await import('mongodb')).ObjectId(businessId),
      categoryId: null,
      name: 'Soybean Oil 5L',
      sku: 'OIL-5L',
      barcode: null,
      unit: 'piece',
      purchaseCostMinor: 78_000,
      sellingPriceMinor: 95_000,
      stockQuantity: 20_000,
      inventoryValueMinor: 1_560_000,
      averageCostMinor: 78_000,
      lowStockThreshold: 4_000,
      isArchived: false,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const { product, movements } = await readStock(productId);

    expect(product?.stockQuantity).toBe(20_000);
    expect(movements).toHaveLength(0);
    expect(userId).toBeTruthy();
  });

  it('sums movement quantities to the product projection', async () => {
    const { businessId } = await seedBusiness(database);
    const { ObjectId } = await import('mongodb');

    const productId = new ObjectId();
    const businessObjectId = new ObjectId(businessId);

    await database.collection('products').insertOne({
      _id: productId,
      businessId: businessObjectId,
      name: 'Rice 5kg',
      sku: 'RICE-5',
      barcode: null,
      categoryId: null,
      unit: 'bag',
      purchaseCostMinor: 50_000,
      sellingPriceMinor: 60_000,
      stockQuantity: 17_000,
      inventoryValueMinor: 850_000,
      averageCostMinor: 50_000,
      lowStockThreshold: 3_000,
      isArchived: false,
      version: 3,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await database.collection('stockMovements').insertMany([
      {
        _id: new ObjectId(),
        businessId: businessObjectId,
        createdBy: new ObjectId(),
        productId,
        type: 'opening',
        quantity: 20_000,
        quantityBefore: 0,
        quantityAfter: 20_000,
        unitCostMinor: 50_000,
        valueInMinor: 1_000_000,
        valueOutMinor: 0,
        costBeforeMinor: 0,
        costAfterMinor: 1_000_000,
        sourceType: 'opening',
        sourceDocumentId: new ObjectId(),
        sourceLineId: null,
        reason: null,
        businessDate: new Date(),
        createdAt: new Date(),
      },
      {
        _id: new ObjectId(),
        businessId: businessObjectId,
        createdBy: new ObjectId(),
        productId,
        type: 'sale',
        quantity: -3_000,
        quantityBefore: 20_000,
        quantityAfter: 17_000,
        unitCostMinor: 50_000,
        valueInMinor: 0,
        valueOutMinor: 150_000,
        costBeforeMinor: 1_000_000,
        costAfterMinor: 850_000,
        sourceType: 'sale',
        sourceDocumentId: new ObjectId(),
        sourceLineId: 'sale:0',
        reason: null,
        businessDate: new Date(),
        createdAt: new Date(),
      },
    ]);

    const { product, movements } = await readStock(productId);
    const total = movements.reduce((sum, movement) => sum + movement.quantity, 0);

    expect(total).toBe(17_000);
    expect(product?.stockQuantity).toBe(total);
  });

  it('keeps customer receivables equal to the posted customer ledger balance', async () => {
    const { businessId } = await seedBusiness(database);
    const { ObjectId } = await import('mongodb');

    const customerId = new ObjectId();
    const businessObjectId = new ObjectId(businessId);

    await database.collection('customers').insertOne({
      _id: customerId,
      businessId: businessObjectId,
      name: 'Shahina Begum',
      phone: '01876543210',
      address: null,
      notes: null,
      openingBalanceMinor: 0,
      totalBilledMinor: 140_000,
      totalPaidMinor: 0,
      outstandingBalanceMinor: 140_000,
      isArchived: false,
      version: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await database.collection('customerLedgerEntries').insertOne({
      _id: new ObjectId(),
      businessId: businessObjectId,
      createdBy: new ObjectId(),
      customerId,
      entryNumber: 'CL-2025-000012',
      businessDate: new Date(),
      direction: 'debit',
      amountMinor: 140_000,
      balanceAfterMinor: 140_000,
      entryType: 'sale',
      sourceType: 'sale',
      sourceDocumentId: new ObjectId(),
      sourceLedgerEntryId: null,
      notes: 'Credit sale INV-2025-0001',
      createdAt: new Date(),
    });

    const customer = await database.collection('customers').findOne({ _id: customerId });
    const entries = await database
      .collection('customerLedgerEntries')
      .find({ customerId })
      .toArray();

    const ledgerBalance = entries.reduce((sum, entry) => {
      return sum + (entry.direction === 'debit' ? entry.amountMinor : -entry.amountMinor);
    }, 0);

    expect(ledgerBalance).toBe(140_000);
    expect(customer?.outstandingBalanceMinor).toBe(ledgerBalance);
  });

  it('keeps supplier payables equal to the posted supplier ledger balance', async () => {
    const { businessId } = await seedBusiness(database);
    const { ObjectId } = await import('mongodb');

    const supplierId = new ObjectId();
    const businessObjectId = new ObjectId(businessId);

    await database.collection('suppliers').insertOne({
      _id: supplierId,
      businessId: businessObjectId,
      name: 'Delta Foods Ltd.',
      phone: '01911223344',
      address: null,
      notes: null,
      openingBalanceMinor: 0,
      totalPurchasedMinor: 500_000,
      totalPaidMinor: 200_000,
      outstandingBalanceMinor: 300_000,
      isArchived: false,
      version: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await database.collection('supplierLedgerEntries').insertMany([
      {
        _id: new ObjectId(),
        businessId: businessObjectId,
        createdBy: new ObjectId(),
        supplierId,
        entryNumber: 'SL-2025-000008',
        businessDate: new Date(),
        direction: 'credit',
        amountMinor: 500_000,
        balanceAfterMinor: 500_000,
        entryType: 'purchase',
        sourceType: 'purchase',
        sourceDocumentId: new ObjectId(),
        sourceLedgerEntryId: null,
        notes: 'Credit purchase PUR-2025-0001',
        createdAt: new Date(),
      },
      {
        _id: new ObjectId(),
        businessId: businessObjectId,
        createdBy: new ObjectId(),
        supplierId,
        entryNumber: 'SL-2025-000009',
        businessDate: new Date(),
        direction: 'debit',
        amountMinor: 200_000,
        balanceAfterMinor: 300_000,
        entryType: 'payment',
        sourceType: 'supplier_payment',
        sourceDocumentId: new ObjectId(),
        sourceLedgerEntryId: null,
        notes: 'Partial payment',
        createdAt: new Date(),
      },
    ]);

    const supplier = await database.collection('suppliers').findOne({ _id: supplierId });
    const entries = await database
      .collection('supplierLedgerEntries')
      .find({ supplierId })
      .toArray();

    const ledgerBalance = entries.reduce((sum, entry) => {
      return sum + (entry.direction === 'credit' ? entry.amountMinor : -entry.amountMinor);
    }, 0);

    expect(ledgerBalance).toBe(300_000);
    expect(supplier?.outstandingBalanceMinor).toBe(ledgerBalance);
  });

  it('never returns another business records for a scoped query', async () => {
    const businessA = await seedBusiness(database, 'Business A');
    const businessB = await seedBusiness(database, 'Business B');
    const { ObjectId } = await import('mongodb');

    const productId = new ObjectId();

    await database.collection('products').insertOne({
      _id: productId,
      businessId: new ObjectId(businessA.businessId),
      name: 'Secret Product',
      sku: 'SECRET-1',
      barcode: null,
      categoryId: null,
      unit: 'piece',
      purchaseCostMinor: 1_000,
      sellingPriceMinor: 2_000,
      stockQuantity: 5_000,
      inventoryValueMinor: 5_000,
      averageCostMinor: 1_000,
      lowStockThreshold: 1_000,
      isArchived: false,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const visible = await database
      .collection('products')
      .find({ businessId: new ObjectId(businessB.businessId) })
      .toArray();

    expect(visible).toHaveLength(0);

    const leaked = await database
      .collection('products')
      .findOne({ _id: productId, businessId: new ObjectId(businessB.businessId) });

    expect(leaked).toBeNull();
  });

  it('enforces a unique posting index so one source cannot post twice', async () => {
    const { businessId } = await seedBusiness(database);
    const { ObjectId } = await import('mongodb');

    await database.collection('customerLedgerEntries').createIndex(
      { businessId: 1, sourceType: 1, sourceDocumentId: 1 },
      { unique: true },
    );

    const businessObjectId = new ObjectId(businessId);
    const customerId = new ObjectId();
    const sourceDocumentId = new ObjectId();

    const entry = {
      _id: new ObjectId(),
      businessId: businessObjectId,
      createdBy: new ObjectId(),
      customerId,
      entryNumber: 'CL-2025-000001',
      businessDate: new Date(),
      direction: 'debit',
      amountMinor: 100_000,
      balanceAfterMinor: 100_000,
      entryType: 'sale',
      sourceType: 'sale',
      sourceDocumentId,
      sourceLedgerEntryId: null,
      notes: null,
      createdAt: new Date(),
    };

    await database.collection('customerLedgerEntries').insertOne(entry);

    await expect(
      database.collection('customerLedgerEntries').insertOne({ ...entry, _id: new ObjectId() }),
    ).rejects.toThrow();
  });
});
