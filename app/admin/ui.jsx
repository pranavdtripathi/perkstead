import { useEffect } from "react";
import { Form, useNavigation } from "react-router";
import { Hub, Plot, Rail } from "@lucasmarkes/hairline/react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { formatMoney, formatPoints } from "../loyalty/math";

export { formatMoney, formatPoints };

export function formatDate(value, withTime = false) {
  if (!value) return "—";
  const d = new Date(value);
  return d.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}

/** Shows an App Bridge toast when an action returns `{ toast }` or `{ error }`. */
export function useActionToast(data) {
  const shopify = useAppBridge();
  useEffect(() => {
    if (!data) return;
    if (data.toast) shopify.toast.show(data.toast);
    if (data.error) shopify.toast.show(data.error, { isError: true });
  }, [data, shopify]);
}

export function useBusy() {
  const nav = useNavigation();
  return nav.state !== "idle";
}

/** A number with its label. `lead` marks the one figure a screen is really about. */
export function Metric({ label, value, help, lead }) {
  return (
    <s-stack gap="small-300">
      <s-text color="subdued">{label}</s-text>
      <span style={{ fontSize: lead ? 32 : 20, lineHeight: 1.2, fontWeight: 650, letterSpacing: lead ? "-0.02em" : "-0.01em", fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" }}>
        {value}
      </span>
      {help ? <s-text color="subdued">{help}</s-text> : null}
    </s-stack>
  );
}

export function MetricGrid({ children, min = 160 }) {
  return (
    <s-grid gridTemplateColumns={`repeat(auto-fit, minmax(${min}px, 1fr))`} gap="large">
      {children}
    </s-grid>
  );
}

const FIGURES = { activity: Plot, people: Hub, rewards: Rail };
const FIGURE_COLOURS = {
  width: 160,
  "--hairline-plate": "#fff",
  "--hairline-hi": "#0f766e",
  "--hairline-edge": "#303030",
  "--hairline-mid": "#8a8a8a",
  "--hairline-lo": "#e3e3e3",
};

/** What a list shows before it has anything in it: what will appear, and how to get there. */
export function EmptyState({ figure, title, children, action }) {
  const Figure = FIGURES[figure];
  return (
    <s-box padding="large">
      <s-stack alignItems="center" gap="small">
        {Figure ? (
          <div aria-hidden="true" style={FIGURE_COLOURS}>
            <Figure theme="light" intensity={0.6} />
          </div>
        ) : null}
        <s-heading>{title}</s-heading>
        <s-paragraph color="subdued">{children}</s-paragraph>
        {action || null}
      </s-stack>
    </s-box>
  );
}

/** A button that asks first. `fields` are posted as hidden inputs once the person confirms. */
export function ConfirmAction({ id, label, heading, confirmLabel, fields, children, busy, variant = "tertiary", tone = "critical", slot, accessibilityLabel }) {
  return (
    <>
      <s-button slot={slot} variant={variant} tone={tone} commandFor={id} command="--show" accessibilityLabel={accessibilityLabel}>
        {label}
      </s-button>
      <ConfirmModal id={id} heading={heading} confirmLabel={confirmLabel} fields={fields} busy={busy} tone={tone}>
        {children}
      </ConfirmModal>
    </>
  );
}

export function ConfirmModal({ id, heading, confirmLabel, fields, children, busy, tone = "critical" }) {
  return (
    <Form method="post">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <s-modal id={id} heading={heading}>
        <s-paragraph>{children}</s-paragraph>
        <s-button slot="primary-action" variant="primary" tone={tone} type="submit" loading={busy || undefined} commandFor={id} command="--hide">
          {confirmLabel}
        </s-button>
        <s-button slot="secondary-actions" commandFor={id} command="--hide">
          Cancel
        </s-button>
      </s-modal>
    </Form>
  );
}

const FIELD_LABELS = {
  title: "Reward name", type: "Reward type", pointsCost: "Coins needed", value: "Amount", minSubtotal: "Minimum order", minTierId: "Available to",
  name: "Tier name", threshold: "Starts at", multiplier: "Coins multiplier", color: "Badge colour", tierWindowDays: "Count spend over the last",
  pointValue: "Value of 1 coin", maxRedeemPercent: "Max % of an order paid with coins", minRedeemSubtotal: "Minimum cart to use coins",
  sliderStep: "Slider step", sliderMinPoints: "Minimum coins per redemption", codeExpiryDays: "Codes expire after", codePrefix: "Code prefix",
  programName: "Program name", locale: "Number and date format", percent: "% of lifetime spend", cap: "Cap per customer",
  pointsPerCurrency: "Back in coins", creditTrigger: "Coins unlock", holdDays: "Wait", fallbackDays: "Unlock anyway after",
  expiryDays: "Coins expire after", expiryWarningDays: "First reminder", expirySecondWarningDays: "Second reminder",
  points: "Coins", daysBefore: "Days early", minWords: "Minimum words", referrerPoints: "Referrer gets", friendPoints: "Friend gets",
  monthlyCap: "Max rewarded referrals a month", orders: "Every (orders)", windowDays: "Within (days)", handle: "Instagram handle",
};
const RULE_LABELS = {
  purchase: "Orders", signup: "Welcome bonus", birthdaySetup: "Add a birthday", birthday: "Birthday gift", review: "Text review",
  photoReview: "Photo review", referral: "Referrals", streak: "Order streak", instagram: "Instagram", newsletter: "Newsletter",
};

/** "birthday.daysBefore" becomes "Birthday gift, Days early". */
export function fieldLabel(key) {
  const [rule, field] = key.includes(".") ? key.split(".") : [null, key];
  const label = FIELD_LABELS[field] || field;
  return rule ? `${RULE_LABELS[rule] || rule}, ${label}` : label;
}

export function FieldErrors({ errors }) {
  if (!errors || !Object.keys(errors).length) return null;
  return (
    <s-banner tone="critical" heading="Nothing was saved. Fix these first:">
      <s-unordered-list>
        {Object.entries(errors).map(([k, v]) => (
          <s-list-item key={k}>
            {fieldLabel(k)}: {v}
          </s-list-item>
        ))}
      </s-unordered-list>
    </s-banner>
  );
}

export const LEDGER_TONES = {
  PURCHASE: "success",
  REDEMPTION: "info",
  REFUND_REVERSAL: "warning",
  EXPIRY: "critical",
  ADJUSTMENT: "neutral",
};

export function ledgerTone(type, points) {
  return LEDGER_TONES[type] || (points >= 0 ? "success" : "neutral");
}
