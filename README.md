# Perkstead

An open-source loyalty app for Shopify. Customers earn coins when they shop, move up tiers, refer friends
and spend their coins at checkout as store credit. You host it, and you own the data.

![Perkstead rewards page with sample data](docs/screenshot.jpg)

> **Status: early.** Perkstead grew out of a loyalty app built for one store. The points engine has automated
> tests, and joining, earning, redeeming, checkout, refunds and cancellations have been tried on a Shopify
> development store. It hasn't run on a live store yet, so try it on a development store first.

## What it does

- **Earning:** orders, sign-ups, birthdays, reviews (Judge.me), referrals, order streaks and Instagram follows
- **Spending:** coins become Shopify store credit from the cart, or single-use discount codes
- **Tiers:** based on spend over a rolling window, with a coin multiplier for each tier
- **Storefront:** rewards page, floating panel, cart slider, product-page message and account card
- **Customer accounts:** rewards page, profile card and order status block, plus a thank-you page block
- **Admin:** members, manual adjustments, earning rules, rewards, tiers, referrals and CSV export
- **Automation:** four Shopify Flow triggers and a Flow endpoint for awarding coins

Amounts follow your store's currency, and you choose the number and date format. By default
100 coins = 1 unit of currency and members get 3% back. The text customers see is English only for now.

## Screenshots

All names and numbers are sample data.

### Storefront

What visitors see before they sign in:

![Rewards page for visitors, with ways to earn and spend coins](docs/screenshots/rewards-page-guest.jpg)

On a phone:

| Rewards page | Pop-up panel | Use coins in the cart |
| --- | --- | --- |
| <img src="docs/screenshots/phone-rewards-page.jpg" width="260" alt="Rewards page on a phone, showing the balance and tier progress"> | <img src="docs/screenshots/phone-panel.jpg" width="260" alt="Rewards panel on a phone, showing rewards to redeem"> | <img src="docs/screenshots/phone-cart.jpg" width="260" alt="Cart slider for choosing how many coins to use"> |

### Admin

**Overview:** sales from rewards, coins, members by tier and the setup checklist.

![Admin overview](docs/screenshots/admin-overview.jpg)

**Members:** search, filter, export and adjust coins.

![Members list](docs/screenshots/admin-members.jpg)

**Rewards & tiers:** rewards, redemption rules and tiers.

![Rewards and redemption rules](docs/screenshots/admin-rewards.jpg)

## How coins stay correct

- Order coins stay **pending** until delivery plus your return window, then unlock.
- Every movement is a ledger row with a unique key, so repeated webhooks never award twice.
- Spending locks the member's row first. If Shopify refuses the reward, the coins go back.
- Storefront requests only trust the customer ID that Shopify signs.

## Try the storefront design

Open [`docs/preview.html`](docs/preview.html) in a browser. It uses sample data and needs no store or server.
Add `?guest` to the address for the signed-out view.

## Set up

You need Node 20.19+ or 22.12+, pnpm 9, PostgreSQL 14+, the [Shopify CLI](https://shopify.dev/docs/api/shopify-cli)
and a Shopify development store.

```bash
pnpm install
cp .env.example .env            # set DATABASE_URL
pnpm setup-db
pnpm shopify app config link    # connect your own Shopify app
pnpm dev
```

For the customer account and thank-you extensions, set `APP_URL` in each `extensions/*/src/api.js` to the
tunnel URL the CLI prints, or to your deployed URL.

Until you press **Go live**, only customers tagged `club-tester` earn coins and see the widget.

### Turn it on in a store

1. **Theme editor > App embeds:** turn on *Perkstead rewards*. Any link to `#club` opens the panel.
2. Create a page at `/pages/rewards` and add the **Club page** block.
3. Add **Use coins** to the cart and **Coins for this product** to product pages.
4. **Settings > Checkout > Customize:** add the Rewards page, Club card, order points and thank-you blocks.
5. In the app, check **Ways to earn** and **Rewards & tiers**. The amounts are starting points, not advice.
6. Place a test order as a `club-tester` customer, then press **Go live**.

For currencies without decimals, such as JPY, set the value of 1 coin to 1.

## Deploy

1. Host the included `Dockerfile` anywhere that runs containers, with a PostgreSQL database.
   It applies database migrations when it starts.
2. Set the variables in `.env.example`. Use a long random `CRON_SECRET`.
3. Replace `https://your-app.example.com` in `shopify.app.toml` and each `extensions/*/src/api.js`.
4. Every hour, run `node scripts/cron.mjs`, or POST to `/internal/cron` with `Authorization: Bearer <CRON_SECRET>`.
   This unlocks and expires coins, and awards birthdays.
5. Run `pnpm shopify app deploy`.
6. Request **protected customer data** access for your app in Shopify, because it reads orders and customers.

To share a database with other apps, add `?schema=perkstead` to `DATABASE_URL`.

Instagram follow checks also need a Meta app with Instagram Login and Meta's app review. They're off by default.

## Development

```bash
pnpm test     # runs on in-process Postgres, no database needed
pnpm lint
pnpm build
pnpm figures  # rebuilds the storefront line drawings after editing scripts/build-figures.mjs
```

| Piece | Where |
| --- | --- |
| Points engine | `app/loyalty/` |
| Admin pages | `app/routes/app.*.jsx` |
| Storefront API (app proxy) | `app/routes/proxy.*.jsx` |
| Customer account and thank-you API | `app/routes/api.*.jsx` |
| Webhooks and integrations | `app/routes/webhooks.*.jsx`, `app/routes/integrations.*.jsx` |
| Theme blocks | `extensions/club-theme/` |
| Customer account and checkout blocks | `extensions/club-account-*`, `extensions/club-thank-you/` |
| Flow triggers | `extensions/club-flow-*` |

To change the look, edit the variables at the top of `extensions/club-theme/assets/club.css`, or pick an accent
colour in the theme editor.

See [CONTRIBUTING.md](CONTRIBUTING.md) to help out and [SECURITY.md](SECURITY.md) to report a vulnerability.

## Credits

Built by [Raj Thakur](https://github.com/raj-thakur-dev) and
[Pranav Dutt Tripathi](https://github.com/pranavdtripathi). Not affiliated with or endorsed by Shopify.

Line drawings by [Hairline](https://github.com/lucasmarkes/hairline) and the sign-in page components by
[Astryx](https://github.com/meta/astryx), both MIT licensed.

## License

[MIT](LICENSE)
