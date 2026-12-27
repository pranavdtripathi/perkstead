import { Form, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import { getSettings, updateSettings, validateEarnRule, validateSettingsInput } from "../loyalty/settings.server";
import { publishConfig } from "../loyalty/config.server";
import { coinValueLabel, earnPercent, pointsPerCurrencyFor, purchasePoints } from "../loyalty/math";
import { FieldErrors, formatMoney, formatPoints, useActionToast, useBusy } from "../admin/ui";

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const s = await getSettings(session.shop);
  return {
    rules: s.earnRules,
    base: {
      pointsPerCurrency: s.pointsPerCurrency,
      pointValue: s.pointValue,
      creditTrigger: s.creditTrigger,
      holdDays: s.holdDays,
      fallbackDays: s.fallbackDays,
      expiryDays: s.expiryDays,
      expiryWarningDays: s.expiryWarningDays,
      expirySecondWarningDays: s.expirySecondWarningDays,
      excludeTags: s.excludeTags.join(", "),
    },
    currency: s.currencyCode,
  };
}

const RULE_FIELDS = {
  purchase: [],
  signup: ["points"],
  birthdaySetup: ["points"],
  birthday: ["points", "daysBefore"],
  review: ["points", "minWords", "requireVerifiedBuyer"],
  photoReview: ["points"],
  referral: ["referrerPoints", "friendPoints", "monthlyCap"],
  streak: ["points", "orders", "windowDays"],
  instagram: ["points", "handle"],
  newsletter: ["points"],
};

export async function action({ request }) {
  const { session, admin } = await authenticate.admin(request);
  const form = await request.formData();
  const current = await getSettings(session.shop);

  const base = validateSettingsInput({
    // Shown to staff as "% back"; stored as coins per unit of currency.
    pointsPerCurrency: form.get("earnPercent") === null || form.get("earnPercent") === "" ? undefined : String(pointsPerCurrencyFor(form.get("earnPercent"), current.pointValue)),
    creditTrigger: form.get("creditTrigger"),
    holdDays: form.get("holdDays"),
    fallbackDays: form.get("fallbackDays"),
    expiryDays: form.get("expiryDays"),
    expiryWarningDays: form.get("expiryWarningDays"),
    expirySecondWarningDays: form.get("expirySecondWarningDays"),
    excludeTags: form.get("excludeTags") ?? "",
  });
  if (base.errors) return { errors: base.errors };

  let rules = current.earnRules;
  for (const [key, fields] of Object.entries(RULE_FIELDS)) {
    const input = { enabled: form.get(`${key}.enabled`) === "on" };
    for (const f of fields) {
      if (f === "requireVerifiedBuyer") input[f] = form.get(`${key}.${f}`) === "on";
      else if (form.get(`${key}.${f}`) !== null) input[f] = form.get(`${key}.${f}`);
    }
    const res = validateEarnRule(key, input, rules);
    if (res.errors) return { errors: Object.fromEntries(Object.entries(res.errors).map(([f, m]) => [`${key}.${f}`, m])) };
    rules = res.data;
  }

  await updateSettings(session.shop, { ...base.data, earnRules: rules });
  await publishConfig(session.shop, admin).catch(() => null);
  return { toast: "Ways to earn saved" };
}

export default function Earn() {
  const { rules, base, currency } = useLoaderData();
  const result = useActionData();
  useActionToast(result);
  const busy = useBusy();
  const errors = result?.errors || {};
  const example = purchasePoints(100, base.pointsPerCurrency);

  return (
    <s-page heading="Ways to earn">
      <Form method="post">
        <s-stack gap="base">
          <FieldErrors errors={result?.errors} />

          <s-section heading="Shopping">
            <s-stack gap="base">
              <s-switch name="purchase.enabled" label="Earn coins on orders" checked={rules.purchase.enabled || undefined} />
              <s-grid gridTemplateColumns="repeat(auto-fit, minmax(220px, 1fr))" gap="base">
                <s-number-field
                  name="earnPercent" error={errors["pointsPerCurrency"]}
                  label="Back in coins"
                  value={String(earnPercent(base.pointsPerCurrency, base.pointValue))}
                  step="0.5"
                  min="0"
                  max="100"
                  suffix="%"
                  details={`${coinValueLabel(base.pointValue, currency)}. A ${formatMoney(100, currency)} order earns ${formatPoints(example)} coins before tier bonus.`}
                />
                <s-select name="creditTrigger" label="Coins unlock" value={base.creditTrigger}>
                  <s-option value="DELIVERED">After delivery</s-option>
                  <s-option value="FULFILLED">After shipping</s-option>
                  <s-option value="PAID">After payment</s-option>
                </s-select>
                <s-number-field name="holdDays" error={errors["holdDays"]} label="Wait (days)" value={String(base.holdDays)} min="0" max="90" details="Return window before coins unlock" />
                <s-number-field
                  name="fallbackDays" error={errors["fallbackDays"]}
                  label="Unlock anyway (days)"
                  value={String(base.fallbackDays)}
                  min="1"
                  max="120"
                  details="Counted from shipping, for couriers that never report delivery"
                />
              </s-grid>
              <s-paragraph color="subdued">
                Coins are earned on what the customer paid for products, after discounts. Shipping, taxes added at checkout and gift cards don't earn.
              </s-paragraph>
            </s-stack>
          </s-section>

          <s-section heading="Account and profile">
            <s-stack gap="base">
              <RuleRow name="signup" error={errors["signup.points"]} rule={rules.signup} label="Welcome bonus on first sign-in" />
              <s-divider />
              <RuleRow name="birthdaySetup" error={errors["birthdaySetup.points"]} rule={rules.birthdaySetup} label="Add a birthday (one time)" />
              <s-divider />
              <RuleRow name="birthday" error={errors["birthday.points"]} rule={rules.birthday} label="Birthday gift (every year)">
                <s-number-field name="birthday.daysBefore" error={errors["birthday.daysBefore"]} label="Days early" value={String(rules.birthday.daysBefore)} min="0" max="30" />
              </RuleRow>
              <s-divider />
              <RuleRow name="newsletter" error={errors["newsletter.points"]} rule={rules.newsletter} label="Subscribe to email marketing (one time)" />
            </s-stack>
          </s-section>

          <s-section heading="Reviews">
            <s-stack gap="base">
              <RuleRow name="review" error={errors["review.points"]} rule={rules.review} label="Text review">
                <s-number-field name="review.minWords" error={errors["review.minWords"]} label="Minimum words" value={String(rules.review.minWords)} min="0" />
                <s-checkbox name="review.requireVerifiedBuyer" label="Verified buyers only" checked={rules.review.requireVerifiedBuyer || undefined} />
              </RuleRow>
              <s-divider />
              <RuleRow name="photoReview" error={errors["photoReview.points"]} rule={rules.photoReview} label="Review with a photo (replaces the text amount)" />
              <s-paragraph color="subdued">Connect Judge.me in <s-link href="/app/settings#integrations">Settings</s-link> so reviews earn coins automatically.</s-paragraph>
            </s-stack>
          </s-section>

          <s-section heading="Referrals">
            <s-stack gap="base">
              <s-switch name="referral.enabled" label="Refer a friend" checked={rules.referral.enabled || undefined} />
              <s-grid gridTemplateColumns="repeat(auto-fit, minmax(200px, 1fr))" gap="base">
                <s-number-field name="referral.referrerPoints" error={errors["referral.referrerPoints"]} label="Referrer gets" value={String(rules.referral.referrerPoints)} suffix="coins" details="When the friend's first order ships" />
                <s-number-field name="referral.friendPoints" error={errors["referral.friendPoints"]} label="Friend gets" value={String(rules.referral.friendPoints)} suffix="coins" details="When they join with the link" />
                <s-number-field name="referral.monthlyCap" error={errors["referral.monthlyCap"]} label="Max rewarded referrals a month" value={String(rules.referral.monthlyCap)} min="0" details="0 = no limit" />
              </s-grid>
            </s-stack>
          </s-section>

          <s-section heading="Order streak">
            <s-stack gap="base">
              <s-switch name="streak.enabled" label="Bonus for repeat orders" checked={rules.streak.enabled || undefined} />
              <s-grid gridTemplateColumns="repeat(auto-fit, minmax(180px, 1fr))" gap="base">
                <s-number-field name="streak.points" error={errors["streak.points"]} label="Bonus" value={String(rules.streak.points)} min="0" suffix="coins" />
                <s-number-field name="streak.orders" error={errors["streak.orders"]} label="Every" value={String(rules.streak.orders)} min="2" max="50" suffix="orders" />
                <s-number-field name="streak.windowDays" error={errors["streak.windowDays"]} label="Within" value={String(rules.streak.windowDays)} min="7" max="730" suffix="days" />
              </s-grid>
              <s-paragraph color="subdued">Counts orders once their return window has passed. With 3 orders in 90 days, the 3rd, 6th and 9th orders earn the bonus.</s-paragraph>
            </s-stack>
          </s-section>

          <s-section heading="Instagram">
            <s-stack gap="base">
              <RuleRow name="instagram" error={errors["instagram.points"]} rule={rules.instagram} label="Follow on Instagram (verified)">
                <s-text-field name="instagram.handle" error={errors["instagram.handle"]} label="Handle" value={rules.instagram.handle} prefix="@" />
              </RuleRow>
              <s-paragraph color="subdued">
                Members message a one-time code to your account, and the app checks they follow you before giving coins. Set up the Meta app in <s-link href="/app/settings#integrations">Settings</s-link> first.
              </s-paragraph>
            </s-stack>
          </s-section>

          <s-section heading="Expiry and exclusions">
            <s-grid gridTemplateColumns="repeat(auto-fit, minmax(220px, 1fr))" gap="base">
              <s-number-field name="expiryDays" error={errors["expiryDays"]} label="Coins expire after (days)" value={String(base.expiryDays)} min="0" details="0 = never expire" />
              <s-number-field name="expiryWarningDays" error={errors["expiryWarningDays"]} label="First reminder (days before)" value={String(base.expiryWarningDays)} min="1" details="Runs the coins expiring trigger in Flow" />
              <s-number-field name="expirySecondWarningDays" error={errors["expirySecondWarningDays"]} label="Second reminder (days before)" value={String(base.expirySecondWarningDays)} min="0" details="0 = no second reminder" />
              <s-text-field name="excludeTags" error={errors["excludeTags"]} label="Exclude customers tagged" value={base.excludeTags} placeholder="staff, wholesale" details="Comma separated" />
            </s-grid>
          </s-section>

          <s-stack direction="inline" justifyContent="end">
            <s-button type="submit" variant="primary" loading={busy || undefined}>
              Save ways to earn
            </s-button>
          </s-stack>
        </s-stack>
      </Form>
    </s-page>
  );
}

function RuleRow({ name, rule, label, error, children }) {
  return (
    <s-grid gridTemplateColumns="2fr 1fr" gap="base" alignItems="center">
      <s-switch name={`${name}.enabled`} label={label} checked={rule.enabled || undefined} />
      <s-number-field name={`${name}.points`} label={`${label}: coins`} labelAccessibilityVisibility="exclusive" error={error} value={String(rule.points)} min="0" suffix="coins" />
      {children ? (
        <s-grid-item gridColumn="span 2">
          <s-box maxInlineSize="240px">
            <s-stack gap="base">{children}</s-stack>
          </s-box>
        </s-grid-item>
      ) : null}
    </s-grid>
  );
}
