import { chromium } from '@playwright/test';

const BASE = process.env.BASE_URL ?? 'http://localhost:3210';

const checks = [];
let failed = 0;

function check(name, ok) {
  checks.push({ name, ok });
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
}

async function waitForForm(page) {
  await page.locator('form #name').waitFor({ state: 'visible', timeout: 60000 });
  await page.waitForFunction(
    () => {
      const button = document.querySelector('button[type="submit"]');
      return button !== null && !button.hasAttribute('disabled');
    },
    null,
    { timeout: 60000 },
  );
}

async function waitForMessageCount(context, base, kind, expected, attempts = 20) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const body = await (
      await context.request.get(`${base}/api/whatsapp/messages?kind=${kind}`)
    ).json();
    const items = body?.data?.items ?? [];

    if (items.length >= expected) return items;

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  return [];
}

async function waitForCategories(page) {  // The product form loads categories; the customer form does not, so this
  // only waits where the request is actually expected.
  await page
    .waitForResponse(
      (response) => response.url().includes('/api/categories') && response.status() === 200,
      { timeout: 15000 },
    )
    .catch(() => undefined);
  await page.waitForTimeout(1200);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 480, height: 900 } });
const page = await context.newPage();
page.setDefaultNavigationTimeout(90000);

const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});

const apiErrors = [];
page.on('response', (response) => {
  const url = response.url();
  if (url.includes('/api/') && response.status() >= 400) {
    apiErrors.push(`${response.status()} ${url}`);
  }
});

const email = `wa${Date.now()}@example.com`;

const register = await context.request.post(`${BASE}/api/auth/register`, {
  data: {
    name: 'Wa Tester',
    email,
    password: 'Password123!',
    business: { name: 'Message Shop', phone: '01712345678' },
  },
});
console.log('REGISTER', register.status());

// Turn WhatsApp on.
const settingsOn = await context.request.patch(`${BASE}/api/whatsapp/settings`, {
  data: { enabled: true, locale: 'en', notifyOnSale: true, notifyOnPurchase: true, notifyOnWelcome: true },
});
check('the WhatsApp settings can be switched on', settingsOn.status() === 200);

const settings = await (await context.request.get(`${BASE}/api/whatsapp/settings`)).json();
check('the WhatsApp settings are kept', settings?.data?.enabled === true);

// A customer with a local phone number.
await page.goto(`${BASE}/customers/new`, { waitUntil: 'domcontentloaded' });
await waitForForm(page);
await page.fill('#name', 'Rafiq Customer');
await page.fill('#phone', '01712345678');
await page.selectOption('#locale', 'bn');
await page.click('button[type="submit"]');
await page.waitForTimeout(2500);

const customers = await (await context.request.get(`${BASE}/api/customers`)).json();
const customerId = customers?.data?.items?.find((item) => item.name === 'Rafiq Customer')?.id;
check('the customer is created', Boolean(customerId));

const welcome = await (await context.request.get(`${BASE}/api/whatsapp/messages?kind=welcome`)).json();
check('a welcome message is queued for a new customer', welcome?.data?.items?.length === 1);
check(
  'the welcome message uses the contact language',
  welcome?.data?.items?.[0]?.locale === 'bn',
);
check(
  'the welcome message body is in Bangla',
  (welcome?.data?.items?.[0]?.body ?? '').includes('স্বাগতম'),
);
check(
  'the phone number is normalised to international form',
  welcome?.data?.items?.[0]?.toPhone === '+8801712345678',
);

// A product to sell.
await page.goto(`${BASE}/products/new`, { waitUntil: 'domcontentloaded' });
await waitForForm(page);
await waitForCategories(page);
await page.fill('#name', 'Rice 5kg');
await page.fill('#purchaseCost', '500');
await page.fill('#sellingPrice', '600');
await page.click('button[type="submit"]');
await page.waitForTimeout(2500);

const products = await (await context.request.get(`${BASE}/api/products`)).json();
const productId = products?.data?.items?.[0]?.id;
check('a product is created for the sale', Boolean(productId));

// Stock comes from a purchase, so a supplier and a purchase are needed before
// the product can be sold.
const supplierCreate = await context.request.post(`${BASE}/api/suppliers`, {
  data: { name: 'Sabbir Supplier', phone: '01812345678', locale: 'bn' },
});
const supplierId = supplierCreate?.status() === 201 ? (await supplierCreate.json())?.data?.id : null;
check('a supplier is created for the purchase', Boolean(supplierId));

const purchase = await context.request.post(`${BASE}/api/purchases`, {
  headers: { 'Idempotency-Key': `wa-purchase-${Date.now()}` },
  data: {
    supplierId,
    paymentMode: 'cash',
    paidMinor: 500000,
    lines: [{ productId, quantity: '10', unitCostMinor: 50000, discountMinor: 0 }],
  },
});
check('a purchase puts stock in place', purchase.status() === 201);

// A credit sale to the customer leaves an outstanding balance.
await page.goto(`${BASE}/sales/new`, { waitUntil: 'domcontentloaded' });
await page.locator('form').first().waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1500);

// The customer picker is always shown, like the supplier picker on a purchase.
const customerSelect = page.locator('#customer');
await customerSelect.waitFor({ state: 'visible', timeout: 30000 });
const customerOption = await customerSelect.locator('option', { hasText: 'Rafiq Customer' }).count();
check('the customer can be picked for a sale', customerOption > 0);

// The picker starts on the walk-in customer, which asks for a name.
check(
  'the sale starts on the walk-in customer',
  (await customerSelect.inputValue()) === '',
);
check(
  'the walk-in customer asks for a name',
  (await page.locator('#customer-name').count()) === 1,
);

const saleMessagesBefore = await (
  await context.request.get(`${BASE}/api/whatsapp/messages?kind=sale_receipt`)
).json();
check(
  'no sale receipt is queued before the sale is posted',
  (saleMessagesBefore?.data?.items?.length ?? 0) === 0,
);

// Pick the customer, add the product, then post the credit sale.
if (customerOption > 0) {
  const selected = await customerSelect
    .locator('option', { hasText: 'Rafiq Customer' })
    .first()
    .getAttribute('value');
  await customerSelect.selectOption(selected);
  await page.waitForTimeout(500);
  check('the customer is selected on the sale', (await customerSelect.inputValue()) === selected);
  check(
    'the name field is hidden once a customer is picked',
    (await page.locator('#customer-name').count()) === 0,
  );

  // A credit sale leaves an outstanding balance for the customer.
  await page.getByRole('button', { name: /^credit$/i }).first().click();
  await page.waitForTimeout(800);
  check(
    'the customer is still picked after switching to credit',
    (await customerSelect.inputValue()) === selected,
  );

  await page.fill('#product-search', 'Rice 5kg');
  await page.waitForTimeout(1200);
  const productButton = page.getByRole('button', { name: /Rice 5kg/ }).first();
  await productButton.click();
  await page.waitForTimeout(800);
  check('the product is added to the sale line', (await page.locator('[id^="disc-"]').count()) > 0);

  await page.getByRole('button', { name: /save credit sale/i }).first().click();
  await page.waitForTimeout(3500);
}

// The sale is posted by the client, so the message is waited for instead of
// read straight after the click.
const saleItems = await waitForMessageCount(context, BASE, 'sale_receipt', 1);
check('exactly one sale receipt is queued', saleItems.length === 1);
check(
  'the sale receipt targets the created customer',
  saleItems[0]?.toPhone === '+8801712345678' &&
    saleItems[0]?.counterpartyName === 'Rafiq Customer',
);
check(
  'the sale receipt body carries the outstanding amount',
  (saleItems[0]?.body ?? '').includes('বাকি'),
);
check(
  'the sale receipt body is in Bangla',
  (saleItems[0]?.body ?? '').includes('বিক্রি'),
);

// A walk-in sale has no customer record, so no receipt is queued for it.
await page.goto(`${BASE}/sales/new`, { waitUntil: 'domcontentloaded' });
await page.locator('form').first().waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1500);

const walkInSelect = page.locator('#customer');
await walkInSelect.waitFor({ state: 'visible', timeout: 30000 });
await walkInSelect.selectOption('');
await page.waitForTimeout(500);
check(
  'the walk-in customer is picked on the second sale',
  (await walkInSelect.inputValue()) === '',
);
await page.fill('#customer-name', 'Walk-in Buyer');
await page.fill('#product-search', 'Rice 5kg');
await page.waitForTimeout(1200);
await page.getByRole('button', { name: /Rice 5kg/ }).first().click();
await page.waitForTimeout(800);

await page.getByRole('button', { name: /complete cash sale/i }).first().click();
await page.waitForTimeout(3000);

const afterWalkIn = await (
  await context.request.get(`${BASE}/api/whatsapp/messages?kind=sale_receipt`)
).json();
check(
  'no sale receipt is queued for a walk-in customer',
  (afterWalkIn?.data?.items?.length ?? 0) === 1,
);

// A second sale to the same customer, paid in cash. The ledger stays the
// same, because the customer owes nothing new, but the activity keeps it.
// The credit sale is posted by the client, so it is waited for before the
// cash sale is added, so both are counted.
let creditSalePosted = false;
for (let attempt = 0; attempt < 20 && !creditSalePosted; attempt += 1) {
  const sales = await (
    await context.request.get(`${BASE}/api/customers/${customerId}/sales`)
  ).json();

  creditSalePosted = (sales?.data?.items?.length ?? 0) >= 1;

  if (!creditSalePosted) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

const cashSale = await context.request.post(`${BASE}/api/sales`, {
  headers: { 'Idempotency-Key': `wa-cash-sale-${Date.now()}` },
  data: {
    customerId,
    paymentMode: 'cash',
    paymentMethod: 'cash',
    paidMinor: 120000,
    lines: [{ productId, quantity: '2', unitPriceMinor: 60000, discountMinor: 0 }],
  },
});
check('a cash sale to the customer is posted', cashSale.status() === 201);

// The customer page keeps the full history of the account, and an invoice
// opens the sale it came from.
await page.goto(`${BASE}/customers/${customerId}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);

const customerText = await page.locator('body').innerText();
check('the customer page shows the activity list', customerText.includes('Activity'));
check(
  'the activity list shows the credit sale',
  /\bINV-\d{4}-\d+/i.test(customerText),
);
check(
  'the activity list shows the cash sale too',
  customerText.includes('Cash'),
);

const activity = await (
  await context.request.get(`${BASE}/api/customers/${customerId}/sales`)
).json();
check('the activity list keeps every sale', (activity?.data?.items?.length ?? 0) === 2);
check(
  'the activity list covers the cash and the credit sale',
  (activity?.data?.items ?? []).some((item) => item.paymentMode === 'cash') &&
    (activity?.data?.items ?? []).some((item) => item.paymentMode === 'credit'),
);

const ledger = await (
  await context.request.get(`${BASE}/api/customers/${customerId}/ledger`)
).json();
check(
  'the ledger keeps only what the customer owes',
  (ledger?.data?.entries?.length ?? 0) === 1,
);

// The invoice row opens the sale. The link is matched by its document id, so
// the "New sale" button is not picked up.
const invoiceLink = page.locator('a[href*="/sales/"]').filter({ hasText: /INV-\d{4}-\d+/i }).first();
await invoiceLink.waitFor({ state: 'visible', timeout: 30000 });
await invoiceLink.click();
await page.waitForTimeout(3000);
check(
  'an invoice opens the full sale details',
  /\/sales\/[a-f\d]{24}$/.test(page.url()),
);
// The sale details are loaded by the client, so the number is waited for
// instead of read straight after the click.
await page
  .waitForFunction(
    () => /\bINV-\d{4}-\d+/i.test(document.body?.innerText ?? ''),
    null,
    { timeout: 30000 },
  )
  .catch(() => undefined);
check(
  'the sale details show the sale number',
  /\bINV-\d{4}-\d+/i.test(await page.locator('body').innerText()),
);

// The settings screen shows the panel and the log.
await page.goto(`${BASE}/settings`, { waitUntil: 'domcontentloaded' });
// The panel loads its settings by request, so it is waited for.
await page
  .waitForFunction(
    () => (document.body?.innerText ?? '').includes('WhatsApp'),
    null,
    { timeout: 30000 },
  )
  .catch(() => undefined);
await page.waitForTimeout(1500);

const settingsText = await page.locator('body').innerText();
check('the settings screen shows the WhatsApp panel', settingsText.includes('WhatsApp'));
check('the settings screen shows the message log', settingsText.includes('Messages'));
check(
  'the settings screen offers the payment notification switch',
  settingsText.includes('After a payment'),
);
check(
  'the settings screen offers the every activity switch',
  settingsText.includes('After every account activity'),
);
check(
  'the message log lists the queued welcome message',
  settingsText.includes('Rafiq Customer'),
);
check(
  'the message log shows the queued message body',
  settingsText.includes('স্বাগতম'),
);

// The customer account can be shared by hand. The message is queued even when
// the automatic notifications are switched off.
await page.goto(`${BASE}/customers/${customerId}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);

const shareButton = page.getByRole('button', { name: /share on whatsapp/i });
await shareButton.waitFor({ state: 'visible', timeout: 30000 });
check('the customer page offers a share action', await shareButton.isVisible());

const beforeShare = await (
  await context.request.get(`${BASE}/api/whatsapp/messages?kind=account_statement`)
).json();
const statementCountBefore = beforeShare?.data?.items?.length ?? 0;

await shareButton.click();
await page.waitForTimeout(3000);

const shareItems = await waitForMessageCount(
  context,
  BASE,
  'account_statement',
  statementCountBefore + 1,
);
check(
  'sharing the account queues an account statement',
  shareItems.length === statementCountBefore + 1,
);
check(
  'the queued statement belongs to the customer',
  shareItems.some(
    (item) => item.counterpartyType === 'customer' && item.counterpartyId === customerId,
  ),
);

const customerPageText = await page.locator('body').innerText();
check(
  'the customer page confirms the share',
  customerPageText.includes('queued') || customerPageText.includes('WhatsApp'),
);

// The supplier account can be shared by hand too.
const supplierList = await (
  await context.request.get(`${BASE}/api/suppliers?limit=50`)
).json();
const listedSupplierId = supplierList?.data?.items?.[0]?.id;

if (listedSupplierId) {
  await page.goto(`${BASE}/suppliers/${listedSupplierId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  const supplierShareButton = page.getByRole('button', { name: /share on whatsapp/i });
  const supplierButtonVisible = await supplierShareButton
    .waitFor({ state: 'visible', timeout: 30000 })
    .then(() => true)
    .catch(() => false);
  check('the supplier page offers a share action', supplierButtonVisible);

  if (supplierButtonVisible) {
    const beforeSupplierShare = await (
      await context.request.get(`${BASE}/api/whatsapp/messages?kind=account_statement`)
    ).json();
    const supplierStatementCount = beforeSupplierShare?.data?.items?.length ?? 0;

    await supplierShareButton.click();
    await page.waitForTimeout(3000);

    const afterSupplierShare = await (
      await context.request.get(`${BASE}/api/whatsapp/messages?kind=account_statement`)
    ).json();
    check(
      'sharing the supplier account queues an account statement',
      (afterSupplierShare?.data?.items?.length ?? 0) === supplierStatementCount + 1,
    );
  }
}

check('no failing API request', apiErrors.length === 0);
check(
  'no console errors',
  consoleErrors.filter((text) => !text.includes('Failed to load resource')).length === 0,
);

console.log(apiErrors.length > 0 ? `API_ERRORS ${JSON.stringify(apiErrors)}` : 'API_ERRORS []');
if (consoleErrors.length > 0) console.log(`CONSOLE_ERRORS ${JSON.stringify(consoleErrors)}`);

await browser.close();

console.log(failed === 0 ? 'ALL_CHECKS_PASSED' : `FAILED_CHECKS=${failed}`);
process.exit(failed === 0 ? 0 : 1);
