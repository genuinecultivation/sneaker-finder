/*
  SNEAKER FINDER — SHOP LIST
  ==========================
  This is the one file to edit when you want to add or remove a shop.

  Every shop below runs on Shopify and has a public "search" page that
  anyone can use. Sneaker Finder asks each shop's own search for the shoe,
  the same way a shopper typing into the shop's search box would.
  Only add a shop if:
    - its website is a Shopify store (test: open
      https://THE-SHOP.com/search/suggest.json?q=dunk in your browser; you
      should see text starting with {"resources":...}),
    - it does not block you, ask you to log in or show a "verify you are
      human" check, and
    - its robots.txt (https://THE-SHOP.com/robots.txt) does not say
      "Disallow: /search".

  Fields:
    id        short name with no spaces (must be unique)
    name      shop name shown on the page
    domain    the shop's web address without https://
    city      where the shop is (shown on each result)
    nyc       true if it has a store you can walk into in the NYC area
    inPerson  true if it has a physical store at all
    kind      "consignment" (resale/consignment), "retail" (sells new
              releases) or "mixed"
    condition what to assume when a listing doesn't say new or used:
              "New" or "Used"
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SneakerStores = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return [
    // ---- New York City ----
    { id: 'stadiumgoods', name: 'Stadium Goods', domain: 'www.stadiumgoods.com', city: 'NYC-based, ships nationwide (online only)', nyc: false, inPerson: false, kind: 'consignment', condition: 'New' },
    { id: 'clientele', name: 'Clientele NYC', domain: 'clientelenyc.com', city: '200 Bowery, Manhattan, NY', nyc: true, inPerson: true, kind: 'mixed', condition: 'New' },
    { id: 'kith', name: 'Kith', domain: 'kith.com', city: 'New York, NY (SoHo, Brooklyn) + online', nyc: true, inPerson: true, kind: 'retail', condition: 'New' },
    { id: 'extrabutter', name: 'Extra Butter', domain: 'extrabutterny.com', city: 'Lower East Side, Manhattan, NY', nyc: true, inPerson: true, kind: 'retail', condition: 'New' },

    // ---- Rest of the country ----
    { id: 'rif', name: 'RIF LA', domain: 'www.rif.la', city: 'Los Angeles & San Francisco, CA', nyc: false, inPerson: true, kind: 'consignment', condition: 'New' },
    { id: 'unitedkicks', name: 'United Kicks', domain: 'www.untdkicks.com', city: 'Corona, CA', nyc: false, inPerson: true, kind: 'consignment', condition: 'New' },
    { id: 'rockcitykicks', name: 'Rock City Kicks', domain: 'rockcitykicks.com', city: 'US shop (see site for stores)', nyc: false, inPerson: true, kind: 'consignment', condition: 'New' },
    { id: 'solestage', name: 'Sole Stage', domain: 'solestage.com', city: 'US shop (see site)', nyc: false, inPerson: true, kind: 'consignment', condition: 'New' },
    { id: 'sneakerpolitics', name: 'Sneaker Politics', domain: 'www.sneakerpolitics.com', city: 'Louisiana & Texas', nyc: false, inPerson: true, kind: 'retail', condition: 'New' },
    { id: 'soleclassics', name: 'Sole Classics', domain: 'www.soleclassics.com', city: 'Columbus, OH', nyc: false, inPerson: true, kind: 'retail', condition: 'New' }
  ];
});
