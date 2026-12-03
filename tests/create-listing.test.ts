import test from "node:test";
import assert from "node:assert/strict";
import {
  draftListingReadiness,
  listingFormData,
  parseListingPhoto,
  parseListingPricing,
  parseRandPrice,
  resolveListingStatus,
  MAX_CREATE_SIZES,
  MAX_PRICE_CENTS,
  SIZES_NEED_PRICE,
  type ListingFormValues,
} from "@/lib/products/create-listing";

const noSizes = { stock: "", sizes: "" };

// ── Reading a rand price ────────────────────────────────────

const PRICES_IN_CENTS: [string, number][] = [
  // One thousand five hundred, however it is written
  ["1500", 150000],
  ["1 500", 150000],
  ["1 500", 150000], // non-breaking space, as en-ZA formatting writes it
  ["1 500", 150000], // thin space
  ["1,500", 150000],
  ["1.500", 150000],
  ["1500.00", 150000],
  ["1500,00", 150000],
  ["1,500.00", 150000],
  ["1.500,00", 150000],
  ["R1,500", 150000],
  ["r1 500", 150000],
  ["R 1 500,00", 150000],
  ["R1,500.00", 150000],
  ["  1500  ", 150000],
  // One rand fifty
  ["1,50", 150],
  ["1.50", 150],
  ["1.5", 150],
  ["R1,50", 150],
  // Everyday prices
  ["149.99", 14999],
  ["149,99", 14999],
  ["0,50", 50],
  ["12,345", 1234500],
  ["999,999", 99999900],
  ["999 999,00", 99999900],
];

for (const [typed, cents] of PRICES_IN_CENTS) {
  test(`the price "${typed}" is ${cents} cents`, () => {
    assert.deepEqual(parseRandPrice(typed), { status: "ok", cents });
  });
}

test("a blank price is empty, not an error", () => {
  assert.deepEqual(parseRandPrice(""), { status: "empty" });
  assert.deepEqual(parseRandPrice("   "), { status: "empty" });
});

const UNREADABLE_PRICES = [
  "0",
  "0.00",
  "-5",
  "abc",
  "12abc",
  "1e3",
  "150.", // a separator with nothing after it
  ",5", // nothing before it
  "1,5,0", // groups that are not thousands
  "1.2.3",
  "1.5000", // four digits after a single separator
  "1,50.00", // a thousands group of two digits
  "1.500.00", // a decimal point repeated
  "0,500", // R0.50 or R500? A thousands group never starts with 0
  "R",
  "R-5",
  "1000000", // over the R999 999 ceiling
  "999 999,01",
];

for (const typed of UNREADABLE_PRICES) {
  test(`the price "${typed}" is an error that names what was typed`, () => {
    const result = parseRandPrice(typed);
    assert.equal(result.status, "error");
    assert.ok(
      result.status === "error" && result.message.includes(`"${typed.trim()}"`),
      `message should quote "${typed}": ${result.status === "error" ? result.message : ""}`,
    );
  });
}

test("the price ceiling matches the variant schema (R999 999)", () => {
  assert.equal(MAX_PRICE_CENTS, 999_999 * 100);
  assert.equal(parseRandPrice("999999").status, "ok");
  assert.equal(parseRandPrice("999999.01").status, "error");
});

test("zero and negative prices say why, not just that they are wrong", () => {
  const zero = parseRandPrice("0");
  assert.ok(zero.status === "error" && /above R0/.test(zero.message));
  const negative = parseRandPrice("-5");
  assert.ok(negative.status === "error" && /below zero/.test(negative.message));
});

// ── Pricing ─────────────────────────────────────────────────

test("a blank price means there is no pricing to save", () => {
  assert.deepEqual(parseListingPricing({ priceInRands: "", ...noSizes }), { ok: true, pricing: null });
});

test("a price becomes cents on a single default option", () => {
  const result = parseListingPricing({ priceInRands: "149.99", stock: "12", sizes: "" });
  assert.deepEqual(result, {
    ok: true,
    pricing: {
      priceInCents: 14999,
      variants: [{ size: "Default", stock: 12 }],
      hasRealSizes: false,
    },
  });
});

test("a comma decimal is read as cents, not silently truncated", () => {
  const result = parseListingPricing({ priceInRands: "149,99", ...noSizes });
  assert.equal(result.ok && result.pricing?.priceInCents, 14999);
});

test("prices that are not plain rand amounts are rejected", () => {
  for (const bad of ["0", "0.00", "-1", "12abc", "1e3", "1000000", "1,5,0", "150."]) {
    const result = parseListingPricing({ priceInRands: bad, ...noSizes });
    assert.equal(result.ok, false, `"${bad}" should be rejected`);
    assert.ok(!result.ok && result.fieldErrors.priceInRands?.[0]);
  }
});

test("a thousands separator is never read as a decimal point", () => {
  // The bug this guards: "1,500" used to become "1,50" and save as R1.50.
  for (const typed of ["1,500", "R1,500.00", "1 500", "1.500,00"]) {
    const result = parseListingPricing({ priceInRands: typed, ...noSizes });
    assert.equal(result.ok && result.pricing?.priceInCents, 150000, typed);
  }
});

test("sizes without a price are a price error, not silently dropped", () => {
  const sizes = JSON.stringify([
    { size: "S", stock: "2" },
    { size: "M", stock: "5" },
  ]);
  for (const priceInRands of ["", "   "]) {
    const result = parseListingPricing({ priceInRands, stock: "", sizes });
    assert.deepEqual(result, { ok: false, fieldErrors: { priceInRands: [SIZES_NEED_PRICE] } });
  }
});

test("sizes are checked even when there is no price", () => {
  const result = parseListingPricing({ priceInRands: "", stock: "", sizes: "not json" });
  assert.ok(!result.ok && result.fieldErrors.sizes?.[0]);
});

test("only blank size chips and no price is still a plain draft", () => {
  const result = parseListingPricing({ priceInRands: "", stock: "", sizes: JSON.stringify([{ size: " ", stock: "1" }]) });
  assert.deepEqual(result, { ok: true, pricing: null });
});

test("stock must be a whole number when there are no sizes", () => {
  const result = parseListingPricing({ priceInRands: "50", stock: "2.5", sizes: "" });
  assert.ok(!result.ok && result.fieldErrors.stock?.[0]);
});

test("zero stock is allowed: the seller is told it shows as sold out", () => {
  const result = parseListingPricing({ priceInRands: "50", stock: "0", sizes: "" });
  assert.equal(result.ok && result.pricing?.variants[0]?.stock, 0);
});

test("sizes replace the default option and keep their own stock", () => {
  const result = parseListingPricing({
    priceInRands: "50",
    stock: "99",
    sizes: JSON.stringify([
      { size: "S", stock: "2" },
      { size: "M", stock: 5 },
      { size: "", stock: "4" }, // an empty chip is ignored
    ]),
  });
  assert.deepEqual(result, {
    ok: true,
    pricing: {
      priceInCents: 5000,
      variants: [
        { size: "S", stock: 2 },
        { size: "M", stock: 5 },
      ],
      hasRealSizes: true,
    },
  });
});

test("an empty sizes list falls back to the default option", () => {
  const result = parseListingPricing({ priceInRands: "50", stock: "4", sizes: "[]" });
  assert.equal(result.ok && result.pricing?.hasRealSizes, false);
  assert.equal(result.ok && result.pricing?.variants[0]?.stock, 4);
});

test("the placeholder name cannot be used as a real size", () => {
  const result = parseListingPricing({
    priceInRands: "50",
    stock: "",
    sizes: JSON.stringify([{ size: "default", stock: "1" }]),
  });
  assert.ok(!result.ok && /not a size buyers can pick/.test(result.fieldErrors.sizes?.[0] ?? ""));
});

test("bad size stock, long names and too many sizes are rejected", () => {
  const cases = [
    JSON.stringify([{ size: "S", stock: "-1" }]),
    JSON.stringify([{ size: "S", stock: "lots" }]),
    JSON.stringify([{ size: "A size name far longer than twenty characters", stock: "1" }]),
    JSON.stringify(Array.from({ length: MAX_CREATE_SIZES + 1 }, (_, i) => ({ size: `S${i}`, stock: "1" }))),
    JSON.stringify({ size: "S" }),
    JSON.stringify(["S", "M"]),
  ];
  for (const sizes of cases) {
    const result = parseListingPricing({ priceInRands: "50", stock: "", sizes });
    assert.ok(!result.ok && result.fieldErrors.sizes?.[0], `should reject ${sizes.slice(0, 40)}`);
  }
});

// ── Photo ───────────────────────────────────────────────────

test("no photo is a valid choice", () => {
  assert.deepEqual(parseListingPhoto({ url: "", key: "", name: "" }), { ok: true, photo: null });
});

test("only files on the upload CDN can be attached", () => {
  assert.deepEqual(
    parseListingPhoto({ url: "https://utfs.io/f/abc", key: "abc", name: "shoe.jpg" }),
    { ok: true, photo: { url: "https://utfs.io/f/abc", key: "abc", name: "shoe.jpg" } },
  );
  assert.equal(
    parseListingPhoto({ url: "https://app123.ufs.sh/f/abc", key: "abc", name: "" }).ok,
    true,
  );
  for (const url of [
    "https://example.com/a.jpg",
    "http://utfs.io/f/abc",
    "data:image/png;base64,AAAA",
    "https://utfs.io.evil.com/f/abc",
  ]) {
    assert.equal(parseListingPhoto({ url, key: "abc", name: "a.jpg" }).ok, false, url);
  }
  assert.equal(parseListingPhoto({ url: "https://utfs.io/f/abc", key: "", name: "a.jpg" }).ok, false);
});

// ── Outcome ─────────────────────────────────────────────────

test("a listing is live only with a price and the seller's go-ahead", () => {
  assert.deepEqual(resolveListingStatus({ wantsLive: true, hasPrice: true }), { status: "live" });
  assert.deepEqual(resolveListingStatus({ wantsLive: true, hasPrice: false }), {
    status: "draft",
    draftReason: "missing_price",
  });
  assert.deepEqual(resolveListingStatus({ wantsLive: false, hasPrice: true }), {
    status: "draft",
    draftReason: "hidden_by_seller",
  });
  // With neither, the missing price is the thing to fix first.
  assert.deepEqual(resolveListingStatus({ wantsLive: false, hasPrice: false }), {
    status: "draft",
    draftReason: "missing_price",
  });
});

// ── Readiness ───────────────────────────────────────────────

const complete = {
  hasPhoto: true,
  priceInRands: "150",
  totalStock: 3,
  description: "Soft fleece hoodie with a kangaroo pocket, barely worn.",
  hasMarketplaceCategory: true,
};

test("a complete listing is 5 of 5 ready", () => {
  const readiness = draftListingReadiness(complete);
  assert.equal(readiness.doneCount, 5);
  assert.equal(readiness.total, 5);
  assert.equal(readiness.ready, true);
  assert.deepEqual(readiness.missing, []);
});

test("readiness names exactly what is missing", () => {
  const readiness = draftListingReadiness({ ...complete, hasMarketplaceCategory: false });
  assert.equal(readiness.doneCount, 4);
  assert.equal(readiness.ready, false);
  assert.deepEqual(
    readiness.missing.map((item) => [item.key, item.missing]),
    [["category", "Choose a marketplace category"]],
  );
});

test("an empty form is 0 of 5 with every requirement listed in order", () => {
  const readiness = draftListingReadiness({
    hasPhoto: false,
    priceInRands: "",
    totalStock: 0,
    description: "",
    hasMarketplaceCategory: false,
  });
  assert.equal(readiness.doneCount, 0);
  assert.deepEqual(
    readiness.missing.map((item) => item.key),
    ["photo", "price", "stock", "category", "description"],
  );
});

test("a short description says how many characters are left", () => {
  const readiness = draftListingReadiness({ ...complete, description: "Nice hoodie, barely worn" });
  const description = readiness.missing.find((item) => item.key === "description");
  assert.equal(description?.missing, "Add 16 more characters to the description");
});

test("a zero or unreadable price is not a price", () => {
  for (const priceInRands of ["0", "abc", "-4", "1,5,0", "150."]) {
    const readiness = draftListingReadiness({ ...complete, priceInRands });
    assert.equal(readiness.items.find((item) => item.key === "price")?.done, false, priceInRands);
  }
});

test("readiness reads the price the way the server does", () => {
  for (const priceInRands of ["1,500", "R1 500", "1,50"]) {
    const readiness = draftListingReadiness({ ...complete, priceInRands });
    assert.equal(readiness.items.find((item) => item.key === "price")?.done, true, priceInRands);
  }
});

// ── What the create screen submits ──────────────────────────

const SCREEN: ListingFormValues = {
  name: "Red Fleece Hoodie",
  description: "Soft fleece hoodie with a kangaroo pocket.",
  priceInRands: "R1,500",
  stock: "4",
  sizes: [],
  globalCategoryId: "clx0global0000000000000001",
  categoryId: "clx0shopcat000000000000001",
  option1Label: "Size",
  option2Label: "Color",
  minWholesaleQty: "6",
  wholesaleOnly: true,
  isActive: false,
  aiGenerated: true,
  photo: { url: "https://utfs.io/f/abc123", key: "abc123", name: "hoodie.jpg" },
};

test("the submitted form data is exactly what the screen shows", () => {
  const form = listingFormData(SCREEN);
  assert.deepEqual(Object.fromEntries(form.entries()), {
    name: "Red Fleece Hoodie",
    description: "Soft fleece hoodie with a kangaroo pocket.",
    priceInRands: "R1,500",
    stock: "4",
    globalCategoryId: "clx0global0000000000000001",
    categoryId: "clx0shopcat000000000000001",
    option1Label: "Size",
    option2Label: "Color",
    minWholesaleQty: "6",
    wholesaleOnly: "on",
    aiGenerated: "on",
    imageUrl: "https://utfs.io/f/abc123",
    imageKey: "abc123",
    imageName: "hoodie.jpg",
  });
  // Switched off on screen → not sent, exactly as an unticked checkbox.
  assert.equal(form.has("isActive"), false);
});

test("toggles and categories follow the screen on every submit, not the first render", () => {
  // A retry after an error: the seller switched the listing back on and
  // cleared both categories. Nothing from the earlier submit leaks in.
  const retry = listingFormData({ ...SCREEN, isActive: true, wholesaleOnly: false, globalCategoryId: "", categoryId: "" });
  assert.equal(retry.get("isActive"), "on");
  assert.equal(retry.has("wholesaleOnly"), false);
  assert.equal(retry.get("globalCategoryId"), "");
  assert.equal(retry.get("categoryId"), "");
});

test("sizes replace the single stock field in the submitted data", () => {
  const sizes = [
    { size: "S", stock: "2" },
    { size: "M", stock: "" },
  ];
  const form = listingFormData({ ...SCREEN, sizes, photo: null });
  assert.equal(form.get("sizes"), JSON.stringify(sizes));
  assert.equal(form.has("stock"), false, "the stock field is not on screen once sizes exist");
  assert.equal(form.get("imageUrl"), "");
});

// ── Shop-level gate ─────────────────────────────────────────

test("the shop-level marketplace rule is read from the live gate", async () => {
  const { shopLevelMarketplaceStandard } = await import("@/lib/marketplace/shop-eligibility");
  const { marketplaceContentStandard } = await import("@/lib/marketplace/eligibility");

  const standard = shopLevelMarketplaceStandard();
  // If this fails, the gate no longer has a shop-level condition where the
  // Add product screen looks for one: update shop-eligibility.ts with it.
  assert.ok(standard, "the marketplace gate has a shop-level condition");

  const now = new Date("2026-11-19T00:00:00Z");
  const strict = marketplaceContentStandard(now).OR?.find((branch) => "shop" in branch);
  assert.deepEqual(shopLevelMarketplaceStandard(now), (strict?.shop as { is: unknown }).is);
});
