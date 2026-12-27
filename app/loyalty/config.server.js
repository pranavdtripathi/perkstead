import { getActiveRewards, getSettings, getTiers, updateSettings } from "./settings.server";
import { fetchShopCurrency, publishStorefrontConfig } from "./shopify-api.server";

/**
 * Public program config for theme Liquid (`app.metafields.club.config`), so
 * product and cart blocks can show "earn X points" without a network call.
 */
export async function buildPublicConfig(shop) {
  const [settings, tiers, rewards] = await Promise.all([getSettings(shop), getTiers(shop), getActiveRewards(shop)]);
  return {
    name: settings.programName,
    live: settings.isLive,
    currency: settings.currencyCode,
    locale: settings.locale,
    pointsPerCurrency: settings.pointsPerCurrency,
    pointValue: settings.pointValue,
    maxRedeemPercent: settings.maxRedeemPercent,
    signupPoints: settings.earnRules.signup.enabled ? settings.earnRules.signup.points : 0,
    tiers: tiers.map((t) => ({ name: t.name, threshold: t.threshold, multiplier: t.multiplier })),
    lowestReward: rewards.length ? Math.min(...rewards.map((r) => r.pointsCost)) : null,
    widget: settings.widget,
  };
}

/** Coins become store credit and discounts, so amounts must be in the store's own currency. */
export async function syncCurrency(shop, admin) {
  const settings = await getSettings(shop);
  const currencyCode = await fetchShopCurrency(admin);
  if (currencyCode && currencyCode !== settings.currencyCode) await updateSettings(shop, { currencyCode });
}

export async function publishConfig(shop, admin) {
  await syncCurrency(shop, admin);
  const config = await buildPublicConfig(shop);
  await publishStorefrontConfig(admin, config);
  return config;
}
