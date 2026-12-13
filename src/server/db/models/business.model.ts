import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

import { CURRENCY } from '@/lib/constants';

const addressSchema = new Schema(
  {
    line1: { type: String, trim: true, maxlength: 200, default: '' },
    city: { type: String, trim: true, maxlength: 80, default: '' },
    district: { type: String, trim: true, maxlength: 80, default: '' },
  },
  { _id: false },
);

const paymentMethodSchema = new Schema(
  {
    code: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const whatsappSettingsSchema = new Schema(
  {
    // Master switch. When it is off no message is queued at all.
    enabled: { type: Boolean, default: false },
    // The language used for a recipient that has no language of their own.
    locale: { type: String, enum: ['en', 'bn'], default: 'en' },
    notifyOnSale: { type: Boolean, default: true },
    notifyOnPurchase: { type: Boolean, default: true },
    notifyOnWelcome: { type: Boolean, default: true },
    // Send a message when a payment is received or made.
    notifyOnPayment: { type: Boolean, default: true },
    // Send a message for every activity of an account. Off by default, because
    // a busy account would produce a lot of messages.
    notifyOnEveryActivity: { type: Boolean, default: false },
  },
  { _id: false },
);
const businessSettingsSchema = new Schema(
  {
    defaultPaymentMethods: {
      type: [paymentMethodSchema],
      default: () => [
        { code: 'cash', label: 'Cash' },
        { code: 'bank', label: 'Bank' },
        { code: 'mfs', label: 'Mobile Financial Service' },
      ],
    },
    allowSaleDiscounts: { type: Boolean, default: true },
    allowPartialPayments: { type: Boolean, default: true },
    lowStockDefaultThreshold: { type: Number, default: 5 },
    invoicePrefix: { type: String, default: 'INV', trim: true, maxlength: 10 },
    businessDayStartsAt: { type: String, default: '00:00' },
    whatsapp: { type: whatsappSettingsSchema, default: () => ({}) },
  },
  { _id: false },
);

/**
 * Tenant and business profile. One document per merchant shop. Financial
 * records reference this document through `businessId`.
 */
const businessSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    ownerName: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    address: { type: addressSchema, default: () => ({}) },
    logoUrl: { type: String, default: null },
    currency: { type: String, default: CURRENCY, enum: [CURRENCY] },
    timezone: { type: String, default: 'Asia/Dhaka', enum: ['Asia/Dhaka'] },
    settings: { type: businessSettingsSchema, default: () => ({}) },
    status: {
      type: String,
      enum: ['active', 'suspended', 'archived'],
      default: 'active',
      index: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'businesses' },
);

applyConnectionGuard(businessSchema);

businessSchema.index({ name: 'text' });

export type BusinessDocument = InferSchemaType<typeof businessSchema>;

export const BusinessModel = models.Business ?? model('Business', businessSchema);
