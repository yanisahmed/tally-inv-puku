This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## WhatsApp messaging

Messages are queued in the same transaction as the business event that caused
them, so a receipt is never sent for a sale that was rolled back. Delivery
happens outside the transaction through a provider.

### Setting up the provider

The Meta WhatsApp Cloud API is used when the deployment is configured. Without
those variables the messages are still queued and shown in the message log, so
the whole flow stays testable without a provider account.

1. Create a Meta Business account and a WhatsApp business phone number.
2. Get a permanent access token from the Meta Business app.
3. Copy the env values into `.env.local`:

```bash
WHATSAPP_PROVIDER_API_KEY=<the permanent access token>
WHATSAPP_FROM_NUMBER=<the WhatsApp business phone number id>
WHATSAPP_API_VERSION=v21.0
```

4. Restart the server. The provider is picked up automatically, so no code
   changes are needed.

### Templates

Business-initiated messages need an approved template. The template name for
each kind of message is configured separately, and a kind with no template
name is sent as plain text, which Meta only allows inside the customer
service window.

```bash
WHATSAPP_TEMPLATE_SALE_RECEIPT=
WHATSAPP_TEMPLATE_PURCHASE_RECEIPT=
WHATSAPP_TEMPLATE_WELCOME=
WHATSAPP_TEMPLATE_PAYMENT_RECEIPT=
WHATSAPP_TEMPLATE_ACCOUNT_STATEMENT=
```

### Delivering the queue

Queued messages are delivered by the dispatcher. Call it from a scheduler with
the shared secret, and it sends the messages that are waiting:

```bash
curl -X POST https://your-app.example.com/api/whatsapp/dispatch \
  -H "Authorization: Bearer $WHATSAPP_DISPATCH_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"limit": 25}'
```

Set the secret before enabling the route:

```bash
WHATSAPP_DISPATCH_SECRET=<a long random value>
```

The dispatcher claims a message before sending it, so two schedulers running
at the same time never send the same message twice. A message that was claimed
but never finished is taken back after ten minutes. A message that fails five
times is left for a manual retry from the message log.

### Cron schedule

`vercel.json` registers a cron for `/api/whatsapp/dispatch`. The schedule in
that file must stay within the plan limit of the Vercel account, so the
committed value is `0 * * * *` (hourly). A Hobby account rejects any schedule
that runs more than once per day. Move the schedule to `*/5 * * * *` only
after upgrading to a plan that allows it.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
