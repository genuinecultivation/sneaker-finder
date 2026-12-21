# Sneaker Finder: where the listings come from

*Written December 2026. Prices and programs change, so re-check anything marked "check" before you rely on it.*

**The idea:** you type one specific shoe and see every place selling it, new and used, with a direct link to each listing. It is **not** a price-history tracker like StockX. It's a "where can I buy this pair right now" page.

**The rule we follow:** we only pull listings automatically when a site offers an official way to do it (an API) or a public search that anyone can use and its rules allow. We never log in anywhere, solve "are you human" checks or get around blocks. If a site can't be read that way, the page shows a **link that opens that site's own search** for the shoe, one click away.

---

## At a glance

| Source | How we get it | Cost | Status in version 1 |
|---|---|---|---|
| **Sneaker shops on Shopify** (Stadium Goods, Clientele NYC, Kith, Extra Butter, RIF LA, United Kicks, Rock City Kicks, Sole Stage, Sneaker Politics, Sole Classics) | Each shop's own public search | Free | ✅ **Live now.** Real listings with sizes and prices |
| **eBay** (new + used, including local pickup near NYC) | Official eBay Browse API | Free (5,000 searches/day) | ✅ Built in, switches on when you add free eBay keys |
| **GOAT** | No public listings API. Affiliate program through the Impact network (links only) | Free to join | 🔗 Search link |
| **Flight Club** (owned by GOAT, NYC store) | No public API. Website blocks automated requests | — | 🔗 Search link |
| **Grailed** | No public API. Terms forbid automated scraping | — | 🔗 Search link |
| **Mercari** | No public API. Terms forbid scraping | — | 🔗 Search link |
| **Poshmark** | No public API. Terms forbid scraping | — | 🔗 Search link |
| **Depop** | Seller-only API. No public search API | — | 🔗 Search link |
| **Facebook Marketplace** | No API. Requires login. Meta forbids scraping | — | 🔗 Search link (NYC) |
| **OfferUp, Craigslist** | No public API. Terms forbid scraping | — | 🔗 Search links |
| **StockX** | Has an API, but it's for sellers managing their own listings, not for search | — | 🔗 Search link only (not a StockX clone) |
| **Google Shopping** | No free API | — | 🔗 Search link as a catch-all |

---

## Each source in plain English

### ✅ Sneaker shops (consignment and retail), working now
Lots of sneaker shops, including consignment shops, run their websites on **Shopify**. Every Shopify store has a public search that is built for anyone to use (it's what powers the search box on their site). Sneaker Finder asks each shop's search for your shoe, the same as a shopper typing into it. It then opens each matching product to see **which sizes are in stock and the price for each size**.

- **What it takes:** nothing. No account, no key.
- **Cost:** free.
- **Rules:** we checked each shop's robots.txt file (the file where a website says what automated visitors may and may not read). None of these shops blocks their search or product pages. We identify ourselves honestly, only search when someone actually searches, and Vercel reuses the same answer for 10 minutes, so shops don't get repeat traffic.
- **Left out on purpose:** Flight Club (blocks automated requests), Round Two and Urban Necessities (their sites refuse automated requests), and Solefly (its robots.txt asks automated visitors not to use its search).
- **Adding a shop:** open `lib/stores.js`. The top of that file explains in plain words how to check whether a shop qualifies and how to add it.
- **Limits:** "New" vs "Used" is read from the listing text (for example "Pre-Owned", "VNDS", "Brand New"). Shops that don't say are assumed **new**. Kith, Extra Butter, Sneaker Politics and Sole Classics sell current releases, so they rarely have older pairs like the 2015 De La Soul.

### ✅ eBay, built in and switched off until you add keys
eBay has an official **Browse API**, made for exactly this: searching live listings.

- **What it takes:** a free eBay developer account and two keys (App ID and Cert ID). They go into Vercel's settings, **never** into the page or this chat. Steps are in `README.md`.
- **Cost:** free. The standard limit is 5,000 searches a day. Each Sneaker Finder search uses 2 (one nationwide, one "local pickup within 50 miles of NYC"), so about 2,500 searches a day.
- **Rules:** eBay's API License Agreement allows showing listings with links back to eBay. Prices must be shown fresh (we fetch live and keep results for 10 minutes at most). eBay also requires every developer to either handle "account deletion" notices or declare that they don't store eBay user data. Sneaker Finder stores nothing, so you choose the exemption (one click, explained in the README). eBay's docs also mention an extra license for some Buy APIs in production. Basic search usually works on a new account, but if eBay asks you to apply, the app will show "eBay: could not reach" until it's approved.
- **Bonus (optional):** if you join the **eBay Partner Network** (free), you can add your campaign ID and earn a small commission when someone buys through your links.

### 🔗 GOAT and Flight Club
GOAT and Flight Club are the same company. Neither offers a public API for searching listings. Flight Club's website blocks automated requests outright. Both have **affiliate programs** (through the Impact network, reported at about 1–2% per sale, check), but those give you tracked links and banners, not a live listings feed. So the page shows a search link for each. If you join the affiliate program later, we can swap in your tracked links.

### 🔗 Stadium Goods (extra)
Stadium Goods is already searched live (it's a Shopify store). We also keep a link to its own search, because its site has filters we don't copy. It has an affiliate program (Rakuten / Sovrn, rates vary, check) that would let us tag those links later.

### 🔗 Grailed, Mercari, Poshmark, Depop
These are great for **used** pairs, but none offers a public search API, and their terms prohibit scraping or automated collection. Third-party "scraper APIs" for these sites exist, but they work by doing exactly what the terms forbid, so we don't use them. You get a one-click search link for each.

### 🔗 Facebook Marketplace, OfferUp, Craigslist (local, in person)
These are where most **local NYC** used pairs show up. Facebook requires a login and Meta forbids automated collection. OfferUp and Craigslist forbid scraping too. The links open each site's search (Facebook goes straight to NYC Marketplace).

### Local NYC shops
- **Clientele NYC** (200 Bowery) is searched live.
- **Kith** and **Extra Butter** are searched live, but they mostly sell new releases.
- **Flight Club** (Broadway) can't be read automatically, so you get a link.
- **Stadium Goods** has its HQ in NYC. Its SoHo store's status is unclear in recent reports, so it's labelled "online".
- Many smaller NYC consignment shops (walk-in buyers like SneakerBuyers.nyc) don't have an online shop to search. If you know one that has one, it can be added to `lib/stores.js` in a minute.

---

## What the De La Soul test found (Dec 20, 2026)
Searching **Nike SB Dunk High "De La Soul"** returned real listings with direct links:
- **United Kicks** (Corona, CA): 2015 pair, size 10, **$250** (new) · 2005 pair, size 11.5, **$650** (pre-owned)
- **RIF LA** (Los Angeles): 2015 pair, sizes 10.5 / 11, **from $325**
- **Stadium Goods**: PRM DLS QS, sizes 9.5 / 13, **from $370** · 2005 Pro SB, size 9, **$844**
- Plus 4 "close matches" (the Dunk **Low** De La Soul), hidden unless you tick "Show close matches".

## Ideas for later
- Join the GOAT / Stadium Goods / eBay affiliate programs and tag the links.
- Add more consignment shops as you find them (any Shopify shop that passes the check in `lib/stores.js`).
- A "watch this shoe" alert that runs on GitHub Actions and emails you when a new listing appears in your size (same approach as Menu Watch).
