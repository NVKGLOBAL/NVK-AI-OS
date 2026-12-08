# NVK OS — Pricing Decision

Date: 2026-12-07 (catch-up sprint)
Status: RECOMMENDATION — needs NvK's pick. Nothing here is a checkout.

## Recommendation

**One price model: Architect at $20/month. Park the $199 one-time price.**

## The conflict

- **$199 one-time** — confirmed by NvK on 2026-11-23. No Stripe product
  exists, no $199 string exists anywhere in the OS code or the store's
  `products.json`, and no gating or license delivery was ever designed.
- **Architect $20/mo** — shown in the in-app PricingPage with a live Stripe
  checkout link (`buy.stripe.com/fZueVdcvack6gvk6251Fe01`). The link works,
  but the app has no entitlement wiring: a buyer pays and gets the same
  free public app. The webhook only logs receipt. That link has been
  removed from the app in this catch-up (replaced with request-access mail).

Both prices cannot be live at once without saying what each one buys.
Today neither buys anything, because nothing is gated.

## Why $20/mo wins

1. **It matches CODEXA.** CODEXA's live tier is $20/mo. One price across
   the NVK AI line is a simpler story than two different prices for two
   sibling products, and one subscription to manage.
2. **Recurring revenue matches recurring cost.** The chat path runs on a
   free keyless cloud gateway today, but that is not a cost NvK controls.
   A one-time sale with an ongoing serving cost is a liability: NvK pays
   to serve that user forever on a single payment. $20/mo pays for the
   gateway, support, and updates as they happen.
3. **It is testable.** $20/mo is a low-friction first sale. If nobody buys
   at $20/mo, the product is not sellable yet — that is useful signal. A
   $199 ask before the product is gated tests nothing but the price.
4. **It fits what Architect would unlock.** Expanded cloud memory, priority
   model routing, and custom plugins are all ongoing services, not
   one-time deliverables. They are also all currently UNBUILT — which is
   why Architect is "coming soon" in the app, not for sale.

## Why $199 one-time is parked, not killed

- A one-time price can work as a limited **Founder lifetime license** —
  e.g. the first 100 buyers, priced to cover roughly two years of serving
  cost — but only AFTER gating exists, and only with a written cap and a
  written refund/transfer policy. None of that exists today.
- If NvK still prefers $199, the gating work is the same; only the Stripe
  product and the price change. The decision is reversible. The $20/mo
  recommendation is about what to sell FIRST, not forever.

## What must exist before ANY sale

1. **Stripe product + price** for Architect $20/mo (NvK creates it in the
   Stripe dashboard — the connector cannot write).
2. **Entitlement check in the app** — an account or a license key the app
   verifies before unlocking paid features. No check, no sale.
3. **Webhook that grants and revokes** — payment succeeds → access on;
   payment fails or subscription cancels → access off, back to Free.
4. **Failure behavior written down** — grace period, then Free tier.
   A paying user must never be locked out of the free app by a billing
   glitch.
5. **Refund line** — one sentence on the pricing page. (Suggested: 7-day
   refund, no questions — NvK's call.)

## What Architect must unlock to be worth $20/mo

Only things that exist or are scheduled to be built, labelled honestly
in the app until they ship:

- Everything in Free (Initiate).
- Expanded cloud memory — planned, not built.
- Priority model routing — planned, not built.
- Custom plugins — planned, not built.

Until at least one of those three ships, Architect stays "coming soon"
with a request-access link. Selling it before then repeats the mistake
the live Stripe link already made.

## The tap NvK must make

Pick one: **$20/mo Architect (recommended)** or **$199 Founder lifetime
(capped, after gating)**. Then create the Stripe product himself and say
go on the gating build. Until then, the OS is free, the pricing page
says so, and no payment link exists in the app.
