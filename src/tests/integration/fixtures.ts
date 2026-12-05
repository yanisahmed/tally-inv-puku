import { ObjectId } from 'mongodb';

/**
 * Fixtures for the integration suite.
 *
 * Every test creates its own business so tenant isolation is exercised by
 * construction, and each fixture uses a unique database.
 */

export interface TestBusiness {
  businessId: string;
  userId: string;
}

export interface TestParty {
  businessId: string;
  userId: string;
  customerId?: string;
  supplierId?: string;
}

/** Insert a business and its owner membership directly. */
export async function seedBusiness(
  database: { collection(name: string): { insertOne(document: unknown): Promise<unknown> } },
  name = 'Rakib General Store',
): Promise<TestBusiness> {
  const businessId = new ObjectId();
  const userId = new ObjectId();

  await database.collection('businesses').insertOne({
    _id: businessId,
    name,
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
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await database.collection('businessMemberships').insertOne({
    _id: new ObjectId(),
    businessId,
    userId,
    role: 'owner',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  return { businessId: businessId.toHexString(), userId: userId.toHexString() };
}
