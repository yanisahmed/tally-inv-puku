import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { REPLICA_SET_URI, integrationDatabaseName, isTestDatabaseAvailable } from '../setup';

/**
 * WhatsApp notification integration tests.
 *
 * These drive the real posting services against a replica-set database so the
 * message queueing, the transaction boundary and the tenant isolation are
 * exercised exactly as they are in production.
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

const { createSale } = await import('@/server/services/sale-service');
const { createPurchase } = await import('@/server/services/purchase-service');
const { createProduct } = await import('@/server/services/product-service');
const { createCustomer } = await import('@/server/services/customer-service');
const { createSupplier } = await import('@/server/services/supplier-service');
const { updateWhatsappSettings } = await import(
  '@/server/services/whatsapp-notification-service'
);
const { renderPurchaseReceipt, renderSaleReceipt, renderWelcome } = await import(
  '@/server/services/whatsapp-templates'
);

const { WhatsappMessageModel } = await import('@/server/db/models/whatsapp-message.model');
const { ProductModel } = await import('@/server/db/models/product.model');
const { SaleModel } = await import('@/server/db/models/sale.model');
const { PaymentModel } = await import('@/server/db/models/payment.model');
const { CustomerModel } = await import('@/server/db/models/customer.model');
const { SupplierModel } = await import('@/server/db/models/supplier.model');
const { StockMovementModel } = await import('@/server/db/models/stock-movement.model');
const { CustomerLedgerEntryModel } = await import('@/server/db/models/customer-ledger-entry.model');
const { SupplierLedgerEntryModel } = await import('@/server/db/models/supplier-ledger-entry.model');
const { BusinessModel } = await import('@/server/db/models/business.model');
const { BusinessMembershipModel } = await import('@/server/db/models/membership.model');
const { closeConnection, getConnection } = await import('@/server/db/client');
const { ObjectId } = await import('mongodb');

describeIfAvailable('whatsapp notifications', () => {
  let businessId: string;
  let otherBusinessId: string;
  let userId: string;

  const businessDate = new Date('2025-03-10T00:00:00.000Z');

  beforeAll(async () => {
    await getConnection();

    const business = await BusinessModel.create({
      name: 'Message Shop',
      ownerName: 'Nadia Akter',
      phone: '01712345678',
      address: null,
      logoUrl: null,
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      settings: {
        defaultPaymentMethods: [{ code: 'cash', label: 'Cash' }],
        allowSaleDiscounts: true,
        allowPartialPayments: true,
        lowStockDefaultThreshold: 5,
        invoicePrefix: 'INV',
        businessDayStartsAt: '00:00',
        whatsapp: {
          enabled: true,
          locale: 'en',
          notifyOnSale: true,
          notifyOnPurchase: true,
          notifyOnWelcome: true,
        },
      },
      status: 'active',
    });

    const otherBusiness = await BusinessModel.create({
      name: 'Other Shop',
      ownerName: 'Someone Else',
      phone: '01812345678',
      address: null,
      logoUrl: null,
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      settings: {
        defaultPaymentMethods: [{ code: 'cash', label: 'Cash' }],
        allowSaleDiscounts: true,
        allowPartialPayments: true,
        lowStockDefaultThreshold: 5,
        invoicePrefix: 'INV',
        businessDayStartsAt: '00:00',
        whatsapp: { enabled: true, locale: 'en' },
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
    otherBusinessId = String(otherBusiness._id);
    userId = String(membership.userId);
  }, 60_000);

  beforeEach(async () => {
    await Promise.all([
      WhatsappMessageModel.deleteMany({}),
      ProductModel.deleteMany({}),
      SaleModel.deleteMany({}),
      PaymentModel.deleteMany({}),
      CustomerModel.deleteMany({}),
      SupplierModel.deleteMany({}),
      StockMovementModel.deleteMany({}),
      CustomerLedgerEntryModel.deleteMany({}),
      SupplierLedgerEntryModel.deleteMany({}),
    ]);

    await BusinessModel.updateOne(
      { _id: businessId },
      {
        $set: {
          'settings.whatsapp': {
            enabled: true,
            locale: 'en',
            notifyOnSale: true,
            notifyOnPurchase: true,
            notifyOnWelcome: true,
          },
        },
      },
    );
  });

  afterAll(async () => {
    await closeConnection().catch(() => undefined);
  });

  let counter = 0;

  async function seedProduct() {
    counter += 1;

    return createProduct({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Rice 5kg',
      sku: `RICE-${counter}`,
      unit: 'piece',
      purchaseCostMinor: 50_000,
      sellingPriceMinor: 60_000,
      openingStock: '10',
      requestId: 'req-test',
    });
  }

  async function seedCustomer(overrides: { locale?: 'en' | 'bn' | null; phone?: string } = {}) {
    counter += 1;

    return createCustomer({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Rafiq Uddin',
      phone: overrides.phone ?? `018112233${String(counter).padStart(2, '0')}`,
      locale: overrides.locale ?? null,
      openingBalanceMinor: 0,
      requestId: 'req-test',
    });
  }

  async function seedSupplier(overrides: { locale?: 'en' | 'bn' | null; phone?: string } = {}) {
    counter += 1;

    return createSupplier({
      businessId,
      createdBy: userId,
      businessDate,
      name: 'Delta Foods',
      phone: overrides.phone ?? `019112233${String(counter).padStart(2, '0')}`,
      locale: overrides.locale ?? null,
      openingBalanceMinor: 0,
      requestId: 'req-test',
    });
  }

  it('queues no message when WhatsApp is switched off', async () => {
    await updateWhatsappSettings(businessId, { enabled: false });

    const customer = await seedCustomer();

    const messages = await WhatsappMessageModel.find({ businessId }).lean();

    expect(messages).toHaveLength(0);
    expect(customer.id).toBeTruthy();
  });

  it('queues a welcome message when a customer account is created', async () => {
    const customer = await seedCustomer();

    const messages = await WhatsappMessageModel.find({ businessId }).lean();

    expect(messages).toHaveLength(1);
    expect(messages[0].kind).toBe('welcome');
    expect(messages[0].counterpartyType).toBe('customer');
    expect(messages[0].counterpartyId.toString()).toBe(customer.id);
    expect(messages[0].status).toBe('queued');
    expect(messages[0].body).toContain('Message Shop');
  });

  it('queues a welcome message when a supplier account is created', async () => {
    const supplier = await seedSupplier();

    const messages = await WhatsappMessageModel.find({ businessId }).lean();

    expect(messages).toHaveLength(1);
    expect(messages[0].kind).toBe('welcome');
    expect(messages[0].counterpartyType).toBe('supplier');
    expect(messages[0].counterpartyId.toString()).toBe(supplier.id);
  });

  it('queues no welcome message when the welcome toggle is off', async () => {
    await updateWhatsappSettings(businessId, { notifyOnWelcome: false });

    await seedCustomer();

    const messages = await WhatsappMessageModel.find({ businessId }).lean();

    expect(messages).toHaveLength(0);
  });

  it('queues a sale receipt that carries the outstanding balance', async () => {
    const product = await seedProduct();
    const customer = await seedCustomer();

    await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: customer.id,
      paymentMode: 'credit',
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 60_000, discountMinor: 0 }],
      idempotencyKey: 'whatsapp-sale-1',
      requestId: 'req-test',
    });

    const messages = await WhatsappMessageModel.find({ businessId, kind: 'sale_receipt' }).lean();

    expect(messages).toHaveLength(1);
    expect(messages[0].counterpartyId.toString()).toBe(customer.id);
    // 120000 minor units is 1200.00 BDT.
    expect(messages[0].body).toContain('1,200.00');
    expect(messages[0].body).toContain('Outstanding');
  });

  it('queues no sale receipt for a walk-in cash sale', async () => {
    const product = await seedProduct();

    await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: null,
      customerName: 'Walk-in Buyer',
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidMinor: 120_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 60_000, discountMinor: 0 }],
      idempotencyKey: 'whatsapp-walkin-1',
      requestId: 'req-test',
    });

    const messages = await WhatsappMessageModel.find({ businessId, kind: 'sale_receipt' }).lean();

    // A walk-in customer has no record and no phone number, so there is
    // nobody to send a receipt to.
    expect(messages).toHaveLength(0);
  });

  it('queues no sale receipt for a walk-in sale with no name', async () => {
    const product = await seedProduct();

    await createSale({
      businessId,
      createdBy: userId,
      businessDate,
      customerId: null,
      customerName: null,
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidMinor: 120_000,
      notes: null,
      lines: [{ productId: product.id, quantity: '2', unitPriceMinor: 60_000, discountMinor: 0 }],
      idempotencyKey: 'whatsapp-walkin-2',
      requestId: 'req-test',
    });

    const messages = await WhatsappMessageModel.find({ businessId, kind: 'sale_receipt' }).lean();

    expect(messages).toHaveLength(0);
  });

  it('queues a purchase receipt that carries the payable', async () => {
    const product = await seedProduct();
    const supplier = await seedSupplier();

    await createPurchase({
      businessId,
      createdBy: userId,
      businessDate,
      supplierId: supplier.id,
      paymentMode: 'credit',
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '3', unitCostMinor: 40_000, discountMinor: 0 }],
      idempotencyKey: 'whatsapp-purchase-1',
      requestId: 'req-test',
    });

    const messages = await WhatsappMessageModel.find({
      businessId,
      kind: 'purchase_receipt',
    }).lean();

    expect(messages).toHaveLength(1);
    expect(messages[0].counterpartyId.toString()).toBe(supplier.id);
    expect(messages[0].body).toContain('Outstanding');
  });

  it('uses the contact language when the contact has one', async () => {
    const customer = await seedCustomer({ locale: 'bn' });

    const messages = await WhatsappMessageModel.find({ businessId, kind: 'welcome' }).lean();

    expect(messages).toHaveLength(1);
    expect(messages[0].locale).toBe('bn');
    expect(messages[0].body).toContain('স্বাগতম');
    expect(customer.id).toBeTruthy();
  });

  it('uses the business default language when the contact has none', async () => {
    await updateWhatsappSettings(businessId, { locale: 'bn' });

    await seedCustomer({ locale: null });

    const messages = await WhatsappMessageModel.find({ businessId, kind: 'welcome' }).lean();

    expect(messages).toHaveLength(1);
    expect(messages[0].locale).toBe('bn');
  });

  it('skips a message whose phone number cannot be used', async () => {
    await seedCustomer({ phone: '123' });

    const messages = await WhatsappMessageModel.find({ businessId }).lean();

    expect(messages).toHaveLength(1);
    expect(messages[0].status).toBe('skipped');
  });

  it('normalises a local phone number into international form', async () => {
    await seedCustomer({ phone: '01712345678' });

    const messages = await WhatsappMessageModel.find({ businessId }).lean();

    expect(messages).toHaveLength(1);
    expect(messages[0].toPhone).toBe('+8801712345678');
    expect(messages[0].status).toBe('queued');
  });

  it('never queues a message for another business', async () => {
    await seedCustomer();

    const messages = await WhatsappMessageModel.find({ businessId: otherBusinessId }).lean();

    expect(messages).toHaveLength(0);
  });

  it('queues exactly one message when the same sale is posted twice', async () => {
    const product = await seedProduct();
    const customer = await seedCustomer();

    const input = {
      businessId,
      createdBy: userId,
      businessDate,
      customerId: customer.id,
      paymentMode: 'credit' as const,
      paidMinor: 0,
      notes: null,
      lines: [{ productId: product.id, quantity: '1', unitPriceMinor: 60_000, discountMinor: 0 }],
      idempotencyKey: 'whatsapp-sale-dedupe',
      requestId: 'req-test',
    };

    await createSale(input);
    await createSale(input).catch(() => undefined);

    const messages = await WhatsappMessageModel.find({ businessId, kind: 'sale_receipt' }).lean();

    expect(messages).toHaveLength(1);
  });

  it('renders a sale receipt without an outstanding line when nothing is owed', () => {
    const body = renderSaleReceipt(
      {
        businessName: 'Message Shop',
        customerName: 'Rafiq Uddin',
        saleNumber: 'INV-1',
        businessDate: '2025-03-10',
        totalMinor: 60_000,
        paidMinor: 60_000,
        outstandingMinor: 0,
      },
      'en',
    );

    expect(body).not.toContain('Outstanding');
    expect(body).toContain('600.00');
  });

  it('renders a purchase receipt with the payable when one remains', () => {
    const body = renderPurchaseReceipt(
      {
        businessName: 'Message Shop',
        supplierName: 'Delta Foods',
        purchaseNumber: 'PUR-1',
        businessDate: '2025-03-10',
        totalMinor: 120_000,
        paidMinor: 0,
        outstandingMinor: 120_000,
      },
      'en',
    );

    expect(body).toContain('Outstanding');
    expect(body).toContain('1,200.00');
  });

  it('renders a welcome message in both languages', () => {
    const facts = {
      businessName: 'Message Shop',
      contactName: 'Rafiq Uddin',
      businessDate: '2025-03-10',
    };

    expect(renderWelcome(facts, 'en')).toContain('Welcome to Message Shop.');
    expect(renderWelcome(facts, 'bn')).toContain('স্বাগতম');
  });
});
