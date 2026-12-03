// ============================================================
// Create listing — pure rules for the one-screen "Add product" flow
// ============================================================
// Everything the create screen and createProductAction need to
// agree on lives here, with no server-only imports, so the form
// can preview the outcome and the action can enforce it:
//
//   - what counts as a price, and which sizes become variants
//   - which uploaded photo may be attached
//   - whether the listing ends up live or as a draft, and why
//   - the marketplace readiness checklist ("4 of 5 ready")
//   - the exact form data the screen submits
//
// The rule that matters most: the action reports what actually
// happened. A listing is "live" only when it is active AND has a
// priced option buyers can order.
// ============================================================

import { isPlaceholderOption } from "@/lib/products/buyer-options";
import { isUploadThingUrl } from "@/lib/video/parse";
import { MIN_LISTING_DESCRIPTION_LENGTH } from "@/lib/marketplace/listing-readiness";

/** The single option a product gets when the seller adds no sizes. */
export const PLACEHOLDER_OPTION = "Default";
/** Most sizes one product can be created with from the create screen. */
export const MAX_CREATE_SIZES = 20;
/** Blank stock means "I have one", never an instant sold-out listing. */
export const DEFAULT_CREATE_STOCK = 1;
const MAX_STOCK = 999_999;
const MAX_SIZE_LABEL = 20;

// ── Price ───────────────────────────────────────────────────

/** The most one option can cost: R999 999, the same ceiling as variantCreateSchema. */
export const MAX_PRICE_CENTS = 99_999_900;
/** Longest price the field accepts. "R 1 000 000,00" is 14 characters. */
export const MAX_PRICE_INPUT_LENGTH = 20;
/** Shown when sizes were added but there is no price to save them with. */
export const SIZES_NEED_PRICE =
  "Add a price to save your sizes, or remove the sizes to save a draft without them.";

export type RandPriceResult =
  | { status: "empty" }
  | { status: "ok"; cents: number }
  | { status: "error"; message: string };

// A thousands group never starts with 0: "0,500" could be R0.50 or R500.
const GROUPED_BY_COMMA = /^[1-9]\d{0,2}(?:,\d{3})+$/;
const GROUPED_BY_DOT = /^[1-9]\d{0,2}(?:\.\d{3})+$/;

function isGrouped(value: string, separator: string): boolean {
  return (separator === "," ? GROUPED_BY_COMMA : GROUPED_BY_DOT).test(value);
}

/**
 * Read a rand price the way South African sellers write one, as
 * integer cents.
 *
 *   "1500", "1 500", "1,500", "1.500", "R1,500"   → R1 500.00
 *   "1500.00", "1500,00", "1,500.00", "1.500,00"  → R1 500.00
 *   "1,50", "1.5"                                 → R1.50
 *
 * - A leading "R" and every kind of space (non-breaking and thin
 *   spaces too) are ignored.
 * - With both "," and ".", the last one is the decimal separator and
 *   the other groups thousands.
 * - With only one kind, a separator followed by exactly three digits
 *   groups thousands (every occurrence must be); a single separator
 *   followed by one or two digits is the decimal separator.
 * - Anything else ("1,5,0", "1.2.3", "150.", ",5") is an error that
 *   quotes what was typed. A price is never quietly reinterpreted.
 *
 * Used by the create screen and by createProductAction, so the
 * preview, the publish button and the saved price always agree.
 */
export function parseRandPrice(raw: string): RandPriceResult {
  const typed = raw.trim();
  if (typed === "") return { status: "empty" };

  const shown = typed.length > 24 ? `${typed.slice(0, 24)}…` : typed;
  const unreadable: RandPriceResult = {
    status: "error",
    message: `We could not read "${shown}" as a price. Type it like 1500 or 149.99.`,
  };

  // \s covers non-breaking (U+00A0), thin (U+2009) and narrow (U+202F) spaces.
  const compact = typed.replace(/\s+/g, "").replace(/^[Rr]/, "");
  if (/^-[\d.,]+$/.test(compact)) {
    return { status: "error", message: `"${shown}" is below zero. Enter a price above R0.` };
  }
  if (!/^[\d.,]+$/.test(compact)) return unreadable;

  const commas = compact.split(",").length - 1;
  const dots = compact.split(".").length - 1;
  let whole: string;
  let fraction = "";

  if (commas === 0 && dots === 0) {
    whole = compact;
  } else if (commas > 0 && dots > 0) {
    // Both kinds: the last one is the decimal separator.
    const decimalAt = Math.max(compact.lastIndexOf(","), compact.lastIndexOf("."));
    const decimal = compact[decimalAt]!;
    const thousands = decimal === "," ? "." : ",";
    const grouped = compact.slice(0, decimalAt);
    fraction = compact.slice(decimalAt + 1);
    if (grouped.includes(decimal) || !/^\d{1,2}$/.test(fraction) || !isGrouped(grouped, thousands)) {
      return unreadable;
    }
    whole = grouped.split(thousands).join("");
  } else {
    // One kind only: thousands when every group after it has 3 digits,
    // decimal when there is one separator followed by 1 or 2 digits.
    const separator = commas > 0 ? "," : ".";
    const parts = compact.split(separator);
    if (parts.length === 2 && /^\d+$/.test(parts[0]!) && /^\d{1,2}$/.test(parts[1]!)) {
      whole = parts[0]!;
      fraction = parts[1]!;
    } else if (isGrouped(compact, separator)) {
      whole = parts.join("");
    } else {
      return unreadable;
    }
  }

  const wholeDigits = whole.replace(/^0+(?=\d)/, "");
  const tooHigh: RandPriceResult = {
    status: "error",
    message: `"${shown}" is more than R999 999. Enter a price up to R999 999.`,
  };
  if (wholeDigits.length > 9) return tooHigh;

  const cents = Number(wholeDigits) * 100 + Number(fraction.padEnd(2, "0"));
  if (cents <= 0) {
    return { status: "error", message: `"${shown}" is not a price buyers can pay. Enter a price above R0.` };
  }
  if (cents > MAX_PRICE_CENTS) return tooHigh;
  return { status: "ok", cents };
}

// ── Pricing + sizes ─────────────────────────────────────────

export interface ListingVariantDraft {
  size: string;
  stock: number;
}

export interface ListingPricing {
  priceInCents: number;
  /** One entry per real size, or a single placeholder option. */
  variants: ListingVariantDraft[];
  /** False when the only option is the placeholder. */
  hasRealSizes: boolean;
}

export type ListingPricingResult =
  | { ok: true; pricing: ListingPricing | null }
  | { ok: false; fieldErrors: Record<string, string[]> };

function parseStock(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= 0 && raw <= MAX_STOCK ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (value === "") return DEFAULT_CREATE_STOCK;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number.parseInt(value, 10);
  return parsed <= MAX_STOCK ? parsed : null;
}

/**
 * Turn the create screen's price, stock and size chips into the
 * variants that will be saved.
 *
 * - No price, no sizes → `pricing: null` (the caller saves a draft).
 * - No price, sizes    → a field error. A size cannot be saved without
 *   a price (priceInCents is required, and a R0 option would be
 *   orderable the moment the product is switched on), and dropping
 *   the sizes silently would lose what the seller typed.
 * - Bad price          → field errors; nothing should be saved.
 * - Sizes              → one variant per size, each with its own stock.
 * - No sizes           → one placeholder variant using the single stock field.
 */
export function parseListingPricing(raw: {
  priceInRands: string;
  stock: string;
  sizes: string;
}): ListingPricingResult {
  const price = parseRandPrice(raw.priceInRands);
  if (price.status === "error") {
    return { ok: false, fieldErrors: { priceInRands: [price.message] } };
  }

  const sized = parseListingSizes(raw.sizes);
  if (!sized.ok) return sized;
  const variants = sized.variants;

  if (price.status === "empty") {
    if (variants.length > 0) {
      return { ok: false, fieldErrors: { priceInRands: [SIZES_NEED_PRICE] } };
    }
    return { ok: true, pricing: null };
  }
  const priceInCents = price.cents;

  if (variants.length > 0) {
    return { ok: true, pricing: { priceInCents, variants, hasRealSizes: true } };
  }

  const singleStock = parseStock(raw.stock);
  if (singleStock === null) {
    return { ok: false, fieldErrors: { stock: [`Stock must be a whole number from 0 to ${MAX_STOCK.toLocaleString("en-ZA")}.`] } };
  }
  return {
    ok: true,
    pricing: {
      priceInCents,
      variants: [{ size: PLACEHOLDER_OPTION, stock: singleStock }],
      hasRealSizes: false,
    },
  };
}

/** The size chips, as variants to save. Empty when the seller added none. */
function parseListingSizes(
  raw: string,
): { ok: true; variants: ListingVariantDraft[] } | { ok: false; fieldErrors: Record<string, string[]> } {
  let rawSizes: unknown = [];
  if (raw.trim() !== "") {
    try {
      rawSizes = JSON.parse(raw);
    } catch {
      return { ok: false, fieldErrors: { sizes: ["Sizes could not be read. Add them again."] } };
    }
  }
  if (!Array.isArray(rawSizes)) {
    return { ok: false, fieldErrors: { sizes: ["Sizes could not be read. Add them again."] } };
  }
  if (rawSizes.length > MAX_CREATE_SIZES) {
    return {
      ok: false,
      fieldErrors: { sizes: [`Add up to ${MAX_CREATE_SIZES} sizes here. You can add more after publishing.`] },
    };
  }

  const variants: ListingVariantDraft[] = [];
  const seen = new Set<string>();
  for (const entry of rawSizes) {
    if (typeof entry !== "object" || entry === null) {
      return { ok: false, fieldErrors: { sizes: ["Sizes could not be read. Add them again."] } };
    }
    const { size, stock } = entry as { size?: unknown; stock?: unknown };
    const label = typeof size === "string" ? size.trim() : "";
    if (label === "") continue;
    if (label.length > MAX_SIZE_LABEL) {
      return {
        ok: false,
        fieldErrors: { sizes: [`"${label.slice(0, MAX_SIZE_LABEL)}…" is too long. Keep each size under ${MAX_SIZE_LABEL} characters.`] },
      };
    }
    // "Default" is the placeholder buyers never see once real sizes exist.
    if (isPlaceholderOption(label)) {
      return { ok: false, fieldErrors: { sizes: [`"${label}" is not a size buyers can pick. Use the real size name.`] } };
    }
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const parsedStock = parseStock(stock);
    if (parsedStock === null) {
      return { ok: false, fieldErrors: { sizes: [`Stock for ${label} must be a whole number from 0 to ${MAX_STOCK.toLocaleString("en-ZA")}.`] } };
    }
    variants.push({ size: label, stock: parsedStock });
  }
  return { ok: true, variants };
}

// ── Photo ───────────────────────────────────────────────────

export interface ListingPhoto {
  url: string;
  key: string;
  name: string;
}

export type ListingPhotoResult =
  | { ok: true; photo: ListingPhoto | null }
  | { ok: false; error: string };

/**
 * The photo the seller picked has already been uploaded to our CDN
 * by the time the form is submitted. Only a CDN file may be attached:
 * a client must not be able to store an arbitrary URL on a product.
 */
export function parseListingPhoto(raw: { url: string; key: string; name: string }): ListingPhotoResult {
  const url = raw.url.trim();
  if (url === "") return { ok: true, photo: null };

  const key = raw.key.trim();
  if (!isUploadThingUrl(url) || key === "" || key.length > 200 || url.length > 500) {
    return { ok: false, error: "That photo could not be attached. Remove it and add it again." };
  }
  const name = raw.name.trim().slice(0, 200) || "product-photo.jpg";
  return { ok: true, photo: { url, key, name } };
}

// ── Outcome ─────────────────────────────────────────────────

export type ListingStatus = "live" | "draft";

/**
 * Why a listing was saved as a draft instead of going live.
 * - missing_price:    no price was given, so buyers cannot order it
 * - hidden_by_seller: the seller switched "Show on catalogue" off
 * - publish_failed:   the price or the publish step did not save, so it stayed hidden
 */
export type DraftReason = "missing_price" | "hidden_by_seller" | "publish_failed";

/** Whether the picked photo ended up on the product. */
export type PhotoOutcome = "attached" | "none" | "failed";

export function resolveListingStatus(input: {
  wantsLive: boolean;
  hasPrice: boolean;
}): { status: ListingStatus; draftReason?: DraftReason } {
  if (!input.hasPrice) return { status: "draft", draftReason: "missing_price" };
  if (!input.wantsLive) return { status: "draft", draftReason: "hidden_by_seller" };
  return { status: "live" };
}

// ── Marketplace readiness ("4 of 5 ready") ──────────────────

export type ReadinessKey = "photo" | "price" | "stock" | "category" | "description";

export interface ReadinessItem {
  key: ReadinessKey;
  /** Short name of the requirement, e.g. "Photo". */
  label: string;
  done: boolean;
  /** What to do about it when it is missing. */
  missing: string;
}

export interface ListingReadiness {
  items: ReadinessItem[];
  doneCount: number;
  total: number;
  missing: ReadinessItem[];
  ready: boolean;
}

/**
 * The same five things the Products page counts as "ready" for
 * marketplace discovery, evaluated against a listing that has not
 * been saved yet.
 */
export function draftListingReadiness(input: {
  hasPhoto: boolean;
  /** The price field as typed; read with parseRandPrice. */
  priceInRands: string;
  totalStock: number;
  description: string;
  hasMarketplaceCategory: boolean;
}): ListingReadiness {
  const hasPrice = parseRandPrice(input.priceInRands).status === "ok";
  const descriptionLength = input.description.trim().length;
  const remaining = Math.max(0, MIN_LISTING_DESCRIPTION_LENGTH - descriptionLength);

  const items: ReadinessItem[] = [
    { key: "photo", label: "Photo", done: input.hasPhoto, missing: "Add a photo" },
    {
      key: "price",
      label: "Price",
      done: hasPrice,
      missing: "Add a price above R0",
    },
    { key: "stock", label: "Stock", done: input.totalStock > 0, missing: "Add at least 1 in stock" },
    {
      key: "category",
      label: "Marketplace category",
      done: input.hasMarketplaceCategory,
      missing: "Choose a marketplace category",
    },
    {
      key: "description",
      label: "Description",
      done: descriptionLength >= MIN_LISTING_DESCRIPTION_LENGTH,
      missing:
        descriptionLength === 0
          ? `Describe it in at least ${MIN_LISTING_DESCRIPTION_LENGTH} characters`
          : `Add ${remaining} more character${remaining === 1 ? "" : "s"} to the description`,
    },
  ];

  const missing = items.filter((item) => !item.done);
  return {
    items,
    doneCount: items.length - missing.length,
    total: items.length,
    missing,
    ready: missing.length === 0,
  };
}

// ── What the create screen submits ──────────────────────────

/** Everything the create screen shows, as it shows it. */
export interface ListingFormValues {
  name: string;
  description: string;
  /** The price field as typed. */
  priceInRands: string;
  /** The single stock field. Only sent when there are no sizes, as only then is it on screen. */
  stock: string;
  sizes: { size: string; stock: string }[];
  globalCategoryId: string;
  categoryId: string;
  option1Label: string;
  option2Label: string;
  minWholesaleQty: string;
  wholesaleOnly: boolean;
  isActive: boolean;
  aiGenerated: boolean;
  photo: ListingPhoto | null;
}

/**
 * The FormData createProductAction receives, built from the screen's
 * state rather than read back from the DOM.
 *
 * WHY: React 19 resets a `<form action={fn}>` after every submission,
 * including one that comes back with an error. A reset puts controlled
 * checkboxes and selects back to the values they were first rendered
 * with, without telling React, so a retry could publish a listing the
 * seller had switched off or drop the category they picked. Building
 * the data from state means a retry sends exactly what is on screen.
 */
export function listingFormData(values: ListingFormValues): FormData {
  const form = new FormData();
  form.set("name", values.name);
  form.set("description", values.description);
  form.set("priceInRands", values.priceInRands);
  if (values.sizes.length > 0) {
    form.set("sizes", JSON.stringify(values.sizes));
  } else {
    form.set("stock", values.stock);
  }
  form.set("globalCategoryId", values.globalCategoryId);
  form.set("categoryId", values.categoryId);
  form.set("option1Label", values.option1Label);
  form.set("option2Label", values.option2Label);
  form.set("minWholesaleQty", values.minWholesaleQty);
  // Checkboxes: present as "on" when ticked, absent when not, as a browser sends them.
  if (values.wholesaleOnly) form.set("wholesaleOnly", "on");
  if (values.isActive) form.set("isActive", "on");
  if (values.aiGenerated) form.set("aiGenerated", "on");
  form.set("imageUrl", values.photo?.url ?? "");
  form.set("imageKey", values.photo?.key ?? "");
  form.set("imageName", values.photo?.name ?? "");
  return form;
}
