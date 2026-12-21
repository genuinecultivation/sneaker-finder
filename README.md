# Sneaker Finder

Type a specific shoe and see every place selling it, new and used, with a direct link to each listing.
See **SOURCE_PLAN.md** for where listings come from and why.

## What's in this folder
| File | What it does |
|---|---|
| `index.html` | The web page (search box, filters, results) |
| `api/search.js` | A small server function that Vercel runs. It does the searching |
| `lib/core.js` | The search engine (you shouldn't need to touch this) |
| `lib/stores.js` | **The list of shops.** Edit this to add or remove a shop |
| `SOURCE_PLAN.md` | Plain-English plan of every source |

No Node.js or installs needed on your Mac. Vercel runs everything.

---

## Part 1: Put it online (about 10 minutes)

**A. Make a GitHub repository**
1. Go to github.com and sign in. Click the **+** in the top-right, then **New repository**.
2. Name it `sneaker-finder`. Choose **Private** if you like. Click **Create repository**.
3. On the next page click the link **"uploading an existing file"**.
4. Open the `sneaker-finder` folder on your Mac in Finder. Select **everything inside it** (`index.html`, `README.md`, `SOURCE_PLAN.md`, and the `api` and `lib` folders) and drag it all onto the GitHub page. Folders keep their structure when you drag them.
5. Click **Commit changes**.
6. Check that the repo now shows `api/search.js` and `lib/core.js` and `lib/stores.js` (click into the folders).

**B. Connect it to Vercel**
1. Go to vercel.com, then **Add New…**, then **Project**.
2. Find `sneaker-finder` in the list and click **Import**. (If it isn't listed, click "Adjust GitHub App Permissions" and allow that repo.)
3. Leave every setting as it is (Framework Preset: **Other**). Click **Deploy**.
4. When it finishes, click the preview to open your site. Try the example **SB Dunk High De La Soul**. You should see real listings from shops like United Kicks, RIF LA and Stadium Goods.

At this point eBay shows as "not set up yet". That's expected.

---

## Part 2: Turn on eBay (free, about 15 minutes)

You'll make two keys on eBay's developer site and paste them **into Vercel only**. Don't paste them into the page, into GitHub files or into chat.

1. Go to **developer.ebay.com** and click **Register**. You can sign in with your normal eBay account. Approval can take up to a day.
2. Once in, open **Application Keys** (under your account name, then "Application Access Keys").
3. Under **Production**, click **Create a keyset**. Give it any name (for example "Sneaker Finder").
4. eBay will ask about **Marketplace Account Deletion** notifications. Choose the option saying you **do not persist eBay data** (the exemption) and save. Sneaker Finder doesn't store any eBay data, so this is accurate.
5. Back on Application Keys, in the **Production** box you'll see **App ID (Client ID)** and **Cert ID (Client Secret)**.
6. In another tab, open your project on **vercel.com**, then **Settings**, then **Environment Variables**. Add two variables:
   - Name `EBAY_CLIENT_ID`. Value: copy the **App ID** from eBay and paste it.
   - Name `EBAY_CLIENT_SECRET`. Value: copy the **Cert ID** from eBay and paste it.
   - Leave "All Environments" ticked and click **Save** for each.
7. In Vercel go to **Deployments**, click the **⋯** on the newest one, then **Redeploy**. (Settings only take effect after a redeploy.)
8. Search again. "Shops searched" at the bottom should now say **eBay: N found**, and eBay listings appear in the results, including ones marked **NYC area** that offer local pickup.

If it says **eBay: could not reach**, hover over it to see why. Usually a key was pasted with a space, or eBay is still approving your account.

**Optional extras (also in Vercel → Environment Variables):**
- `NYC_ZIP`: the ZIP code used for "local pickup near NYC" (default `10001`, Midtown). Pickup radius is 50 miles.
- `EBAY_CAMPAIGN_ID`: if you join the free **eBay Partner Network** (partnernetwork.ebay.com), paste your Campaign ID here to earn commission on eBay links.

---

## Adding another shop
Open `lib/stores.js` on GitHub (click the file, then the ✏️ pencil). The top of the file explains how to check whether a shop qualifies. Copy one of the existing lines, change the details and click **Commit changes**. Vercel updates the site by itself in about a minute.

## How it behaves
- **Search shows one card per shoe**, not per listing. Each card says how many stores have it (and how many are near you in NYC), the lowest price, and how many listings are new vs used.
- **Click a shoe** to see every listing for it in one place: price, size, condition, store and location, with a "View listing" button that opens that exact size on the store's site. The address bar updates, so you can copy the link and send someone straight to that shoe.
- **How listings are matched to the same shoe:** first by Nike's style code (e.g. 748751-177) when the store shows it, then by name plus release year. A listing that doesn't say which release it is (common on eBay) gets its own card marked "release year not stated" instead of being guessed onto the wrong shoe.
- Every search checks the shops live. Vercel reuses the same answer for 10 minutes so shops aren't hit repeatedly.
- "Close matches" are listings missing one word of your search, for example the Dunk **Low** when you searched Dunk **High**. They're hidden until you tick the box.
- Filters (size, condition, location, price sort) apply to both the shoe cards and the listing table.
- Sites that can't be searched automatically (GOAT, Flight Club, Grailed, Mercari, Poshmark, Depop, Facebook Marketplace, OfferUp, Craigslist, StockX) appear as one-click search links under the results.
