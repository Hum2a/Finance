# Open Banking for this app

> Research from 1 October 2026. There is still no bank feed. Any valid email can sign in, and each person sees only their own rows.

> Update 2 January 2027 (PRJ-2150): the Emma sheet sync now supplies daily balances for most accounts and cards (4 of 5 cards fresh on 2 Jan 2027), which covers the original balance-freshness need at no extra consent or cost. Recommendation recorded: keep Emma as the primary feed, stay manual for the rest, and only build Enable Banking (Monzo) or Trading 212 valuation sync if Emma coverage lapses or a valuation gap actually bites. Both remain credential/consent-gated owner steps (PRJ-2091, PRJ-2092); no feed is implemented by this note.

Status: research only. No code. Checked 1 October 2026.

This note assumed one person tracking their own savings. The question is whether a UK account-information aggregator, or a provider's own API, can fill `balance_snapshots` without a commercial Open Banking contract.

## Decision

Do not sign an aggregator contract. Use two narrow feeds, and leave the rest manual.

1. **Enable Banking, restricted production.** Their published terms allow free personal use of production data, limited to bank accounts you link yourself. Use it for the Monzo current account, and for the Chase saver only if the first consent actually returns that account.
2. **Trading 212's own API** for the Stocks & Shares ISA valuation. It does not cover the Cash ISA.
3. **Stay manual** for the Trading 212 Cash ISA, Nationwide Flex Regular Saver, Coventry 1 Year Fixed ISA, Skipton Lifetime ISA, and Paragon 120 Day Notice. Those products are outside what UK account-information services are required to expose, and two of the institutions do not publish an Open Banking interface at all.

TrueLayer, Yapily, Plaid (UK), Tink, Salt Edge, Finexer, and Moneyhub are business products. GoCardless Bank Account Data (the old Nordigen free tier) is closed to new signups. None of them is a sensible default for this app.

## What "Open Banking" can see

UK account information (AIS) covers **payment accounts**. A balance is available only when both of these are true:

- The institution is an account provider (an ASPSP) with a live dedicated interface.
- The product is a payment account the customer can already see in that institution's online channel.

Current accounts qualify. Easy-access savings sometimes qualify, when the bank treats them as payment accounts. Fixed terms, notice accounts, Lifetime ISAs, regular savers that only accept a monthly deposit, and investment ISAs generally do not. An aggregator cannot invent coverage the bank does not publish.

Rates, bonus end dates, and ISA subscription intent are not part of a balance feed. Those stay manual even when a balance syncs.

## Consent clocks

Two clocks get conflated. They are not the same thing.

**UK rule, still current.** The Open Banking customer-experience guidelines (latest text, published 18 March 2026) say the customer reconfirms consent **with the account-information provider at least every 90 days**. They do **not** re-authenticate at the bank every 90 days, except in permitted cases (fraud, revoked access, or a request for sensitive data such as transactions older than 90 days). The guidelines tell providers to request a long-lived bank consent. A consent that is itself capped at 90 days forces a full bank login every time.

**What an aggregator actually stores.** Enable Banking's FAQ says each bank returns `maximum_consent_validity`. For most of their banks that cap is **180 days**. You renew when `valid_until` is reached. There is no separate silent refresh. Their example of 15,552,000 seconds is exactly 180 days. That figure is per bank, not a UK legal maximum.

For this app, store the bank's `valid_until` and stop syncing when it passes. A banner asks the user to reconnect. A Worker cron cannot renew consent. If Enable Banking also requires the UK 90-day reconfirmation inside their own app, that is a second user action, not something to invent on top.

## Aggregators

| Provider | Personal / non-commercial production | Price an individual would actually pay | Fit |
| --- | --- | --- | --- |
| **Enable Banking** restricted production | Yes. Terms say production is free for linked accounts, for evaluation or the personal use of a private individual. Full production needs a contract and KYB. | £0 while you only read accounts you linked. Commercial pricing is quoted, volume-based, with a monthly minimum. | **Use this.** |
| GoCardless Bank Account Data (ex-Nordigen) | Was the usual free hobby tier. | New signups are disabled and the product is being wound down. | Do not start here. |
| Plaid | No UK personal tier. UK and EU customers are offered **Custom** plans only. Sandbox is free. The US pay-as-you-go hobby plan does not apply. | Sales quote. | No. |
| TrueLayer, Yapily, Tink, Salt Edge, Finexer | Business onboarding. You use their FCA permission (often as an agent) to serve end users. I did not find a published personal-use production licence. | Sales or volume tiers. Sandboxes are free and return fake data. | No, for one user's own accounts. |
| Monolay | Published business tiers, not a personal licence. | Takeoff is £100/month plus £0.25 per authorised consent. Climb is £250/month plus £0.10 per consent. | No. |
| Moneyhub | Consumer app and a business data API. | Not a self-serve personal developer API. | No. |

Enable Banking's restricted mode is deliberately awkward: you whitelist each account once in their control panel, then you run the bank consent again through the API. Only the second consent grants read access. The app can only read accounts that were whitelisted. That matches a single-user tracker.

I did not pull their live `GET /aspsps?country=GB` list (it needs an API key). Coverage below is from each institution's own Open Banking presence, not from an aggregator's marketing page. The first real consent is the check that matters.

## Your providers

Seed data in `packages/db/seed.ts`. Eight accounts.

| Provider | Account | Kind | Can a sync see it? |
| --- | --- | --- | --- |
| Monzo | Current Account | Current account | **Yes.** Monzo is an Open Banking account provider. Their AIS API returns the current account. Pots are a Monzo-specific extra and are not in this seed. Their older personal developer API still has public docs, including pots, but people reported new OAuth logins failing through 2025, and that API is not the Open Banking one. Prefer the aggregator over betting on the personal API. |
| Chase | Chase Saver | Easy-access saver | **Maybe.** Chase UK publishes an AIS interface for FCA-authorised providers and describes it as access to Chase UK accounts, balances, and transactions. They do not publish a product list that names saver accounts separately from the current account. Easy-access savers are the savings type most likely to appear. Confirm on the first consent. If the consent returns only the current account, leave the saver manual. |
| Nationwide | Flex Regular Saver | Regular saver, £250/month | **Unlikely.** Nationwide is a CMA9 account provider, so a current account would sync. A regular saver is a restricted deposit product, not a general payment account. Do not plan on it. |
| Trading 212 | Stocks & Shares ISA | Investment ISA | **Yes, but not via Open Banking.** The public API is enabled only for Invest and Stocks ISA. `GET /api/v0/equity/account/summary` returns `totalValue` in the account currency. Rate limit is one request per 5 seconds. You create the key in your own Trading 212 account. |
| Trading 212 | Cash ISA | Cash ISA | **No.** The same docs say the API is not enabled for Cash ISA. Trading 212 is not an Open Banking account provider for this product. |
| Coventry | 1 Year Fixed ISA | Fixed cash ISA | **No.** Coventry publishes an AIS developer portal, aimed at accounts they treat as payment accounts (their open-data metrics page is about personal current accounts). A fixed ISA cannot be paid from during the term. Expect it to be absent. |
| Skipton | Lifetime ISA | Lifetime ISA | **No.** No public Skipton developer portal. Skipton has used Open Banking as a *consumer* (mortgage affordability), which is the opposite direction. A Lifetime ISA is not a payment account. |
| Paragon | 120 Day Notice | Notice savings | **No.** No confirmed Paragon Open Banking interface. A notice account is not a payment account while withdrawals need notice. |

So the realistic synced set is: Monzo current, Trading 212 Stocks ISA, and Chase Saver if the consent lists it. Five of eight seed accounts stay manual. That is a property of the products, not of which aggregator you pick.

## Direct APIs worth using

**Trading 212.** Personal API key and secret. Read `totalValue` for the Stocks ISA. Do not send orders from this app. The API can trade; this app should call the summary endpoint only. Cash ISA stays manual. Values are decimal pounds in the primary currency; convert the decimal string to integer pence. Reject anything that is not GBP.

**Monzo personal API.** Documented, and it can list pots, but it is a poor dependency: access is per developer client, new logins have been unreliable, and Open Banking already covers the current account. Skip it unless Enable Banking fails to return the current account.

**Chase, Nationwide, Coventry.** Their dedicated interfaces are for FCA-authorised providers with a certificate. An individual cannot call them. That is what the aggregator is for.

## How a synced balance would land

`accounts.source` is already `manual` or `api`. `external_id` is unique per user and source when it is set. `balance_snapshots` has no source of its own. The same calendar day is unique on `(account_id, recorded_on)`, and `upsertBalanceSnapshot` replaces that day's pence.

Keep one history. Do not add a second balance table.

### Link

An account is either linked or not.

- Linked: `source = api`, `external_id` set to the bank's account id (or the Trading 212 account id). A small link record holds the feed (`enable_banking` or `trading212`), the consent id, and `valid_until`.
- Not linked: `source = manual`, `external_id` null. The sheet behaves exactly as it does now.

Linking is explicit. A consent that returns three accounts does not auto-create rows. The user matches each returned account to an existing row, or creates one. That avoids a Chase current account appearing beside the saver you actually track.

### Write

Once a day, for each linked account whose consent is still valid:

1. Read the balance. Parse a decimal string to integer pence. No floating point.
2. `recorded_on` is that calendar day in `Europe/London`, not the server's zone.
3. Upsert the snapshot for that account and day.

`upsertBalanceSnapshot` will overwrite today's row. That is wrong if you typed a correction this morning and the sync runs this evening. Add an origin on the snapshot (`manual` or `api`) before building the sync.

- If today's row is missing, insert with origin `api`.
- If today's row is `api`, replace the pence.
- If today's row is `manual`, leave it. The next London day gets the API figure.

The bulk-edit bar stays the manual path. It already posts one snapshot per edited account with `keepNote`. Those writes set origin `manual`. An API sync must not go through that bar, and the bar must not clear `external_id`.

A same-day manual edit of a linked account is a correction, not an unlink. The link remains. Tomorrow's sync resumes.

### What sync does not touch

- `rate_history`, notes, maturity, notice days, monthly limit, deposit day, ISA type.
- `contributions`. Do not infer a regular-saver deposit or an ISA subscription from a bank transaction in the first version. The allowance maths depends on those rows being intentional.
- Archived accounts. Skip them.
- Auth sessions and the audit user. A sync is not a restore.

Record the sync in `audit_events` as a `bulk_update` with a detail such as `{ source: "api", count, recordedOn }`. No tokens, no consent secrets.

### Consent and failure

Store `valid_until`. When it has passed, stop calling the bank. The account stays on the sheet with its last snapshot. The UI says the connection needs a refresh. Do not write a zero balance.

A failed call (timeout, 401, revoked consent) leaves the last good snapshot in place and sets a link error the sheet can show. The existing 30-day stale marker then means "no successful reading", which is the right signal for a linked account that has gone quiet.

Tokens and the Trading 212 secret are Worker secrets, same as `DATABASE_URL`. They never go in the client, the audit detail, or a backup. A JSON backup of savings rows can include `external_id`. It must not include access tokens. Restore already rewrites `user_id` and does not touch auth tables; keep it that way.

## Accounts that cannot be synced

They remain normal rows.

- `source` stays `manual`.
- No `external_id`, so nothing tries to fetch them.
- The sheet shows them as not connected, not as an error.
- Balances, rates, and contributions keep working through the grid.
- Deleting or archiving is unchanged.

Do not hide them, and do not drop them from the dashboard totals. The footer is "all accounts", synced or not. A gap is an unlinked account with an old snapshot, which the stale marker already covers.

If a later consent starts returning one of them (for example Nationwide exposes the regular saver), link that single row. History already on the row stays. The next sync upserts from that day forward.

## What not to build

- A commercial TrueLayer or Yapily integration, or an FCA registration, for eight accounts.
- Payment initiation.
- Transaction import as a way to fill contributions.
- Automatic AER from the bank. Product names in AIS are not a rate feed.
- Writing a balance for an account the consent did not return.

## Sources

- Open Banking, account-information consent guidelines, latest (90-day reconfirmation with the AISP, not a bank login): https://standards.openbanking.org.uk/customer-experience-guidelines/account-information-services/account-information-consent/latest/
- Enable Banking terms (restricted production, personal use, free): https://enablebanking.com/terms/
- Enable Banking, linking your own accounts: https://enablebanking.com/docs/api/linked-accounts/
- Enable Banking FAQ (`maximum_consent_validity`, often 180 days; commercial pricing is quoted): https://enablebanking.com/docs/faq/
- Plaid billing (UK/EU production is Custom only): https://plaid.com/docs/account/billing/
- Monolay pricing: https://monolay.co.uk/pricing
- GoCardless Bank Account Data closed to new signups: reported on Open Banking Tracker, "Free & Indie Open Banking APIs (2026)", and on GoCardless's own disabled-signup page
- Trading 212 public API, Invest and Stocks ISA only: https://docs.trading212.com/api/account-data
- Trading 212 account summary (`totalValue`, 1 request / 5 seconds): https://docs.trading212.com/api/accounts/getaccountsummary
- Chase UK, information for third-party providers: https://www.chase.co.uk/gb/en/information-for-tpps/
- Coventry Building Society developer portal: https://developer.coventrybuildingsociety.co.uk/
- Monzo Open Banking API, including pots as an extension: https://docs.monzo.com/open-banking/
- Monzo personal API reference: https://docs.monzo.com/
