import { sellerCta } from "@/lib/config/seller-cta";
import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";

import { SeoPageShell, SeoCta } from "@/components/seo/seo-page";
import { SeoFaq } from "@/components/seo/faq";
import { TfButton } from "@/components/tf/button";
import { TfHeroFont } from "@/components/tf/tf-fonts";
import { PLANS, planPrice, planPricePerMonth } from "@/lib/billing/plans";
import { choosePlanHref } from "@/lib/billing/upgrade-copy";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://tradefeed.co.za";

// Prices in the metadata come from the same table as the cards below.
const FROM_PRICE = planPricePerMonth("starter");
const PAGE_TITLE = `TradeFeed Pricing — Free to Start, Plans from ${FROM_PRICE}`;

export const metadata: Metadata = {
  // The root layout appends the brand — don't repeat it here. The Open Graph
  // title below is not templated, so it keeps the brand.
  title: `Pricing — Free to Start, Plans from ${FROM_PRICE}`,
  description:
    `Honest pricing in rand: Free (20 products, 10 AI listings/month), Starter ${planPrice("starter")}, Pro ${planPrice("pro")}, Pro AI ${planPrice("pro-ai")}. No hidden fees, no card to start, cancel anytime.`,
  alternates: { canonical: `${APP_URL}/pricing` },
  openGraph: {
    title: PAGE_TITLE,
    description: `Free for 20 products. Paid plans from ${FROM_PRICE}. Prices in rand, cancel anytime.`,
    url: `${APP_URL}/pricing`,
    siteName: "TradeFeed",
    type: "website",
  },
};

const FAQ = [
  { q: "Is the free plan really free forever?", a: "Yes. 20 products, 10 AI listings a month, your shop link, and WhatsApp ordering — free with no time limit and no card required." },
  { q: "Are there transaction fees?", a: "No. TradeFeed doesn't take a cut of your sales. Buyers pay you directly — EFT, PayFast, or cash on delivery." },
  { q: "How do I pay for a plan?", a: "Subscriptions are billed in rand through PayFast — card, EFT, or any PayFast-supported method." },
  { q: "Can I cancel anytime?", a: "Yes. Cancel from your dashboard whenever you like; your shop drops back to the free plan instead of disappearing." },
  { q: "Which plan includes a custom domain?", a: "Custom domains (like yourbrand.co.za) are included on Pro and Pro AI. Connect yours from your dashboard's settings page." },
];

export default function PricingPage() {
  return (
    <SeoPageShell breadcrumb={{ name: "Pricing", path: "/pricing" }}>
      <TfHeroFont />
      <h1
        className="font-tf-hero font-semibold text-tf-ink"
        style={{ fontSize: "clamp(2.5rem, 6vw, 4rem)", lineHeight: "1.05", letterSpacing: "-0.035em" }}
      >
        Honest pricing, in rand
      </h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-tf-stone-600">
        Start free with 20 products and 10 AI listings a month. Upgrade when the orders say so.
        No transaction fees, no hidden costs, cancel anytime.
      </p>

      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PLANS.map((plan) => (
          <div
            key={plan.name}
            className={
              plan.popular
                ? "relative rounded-xl border-2 border-tf-primary bg-tf-raised p-5 shadow-tf-md"
                : "rounded-xl border border-tf-stone-200 bg-tf-raised p-5 shadow-tf-sm"
            }
          >
            {plan.popular && (
              <span className="absolute -top-3 left-5 rounded-full bg-tf-primary px-2.5 py-0.5 text-[11px] font-medium text-white">
                Most popular
              </span>
            )}
            <h2 className="font-tf-display text-lg font-semibold">{plan.name}</h2>
            <p className="mt-1 tabular-nums">
              <span className="font-tf-display text-4xl font-semibold">R{plan.priceMonthly}</span>
              <span className="text-sm text-tf-stone-500">/month</span>
            </p>
            <p className="mt-1 text-xs text-tf-stone-500">{plan.blurb}</p>
            <ul className="mt-4 space-y-2 text-sm text-tf-stone-600">
              {plan.features.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-tf-primary" />
                  {f}
                </li>
              ))}
            </ul>
            <TfButton asChild fullWidth variant={plan.popular ? "primary" : "secondary"} className="mt-5">
              {/* Free uses the one seller sign-up path. A paid plan survives
                  sign-up: see choosePlanHref / app/choose-plan. */}
              <Link href={plan.priceMonthly === 0 ? sellerCta().href : choosePlanHref(plan.slug)}>
                {plan.priceMonthly === 0 ? "Start free" : `Choose ${plan.name}`}
              </Link>
            </TfButton>
          </div>
        ))}
      </div>

      <p className="mt-6 text-sm text-tf-stone-500">
        Not sure where to start? Begin free —{" "}
        <Link href="/create-online-shop" className="text-tf-primary underline underline-offset-2">
          your shop can be live in under 3 minutes
        </Link>
        . Billing is handled securely through PayFast.
      </p>

      <SeoCta />
      <SeoFaq items={FAQ} />
    </SeoPageShell>
  );
}
