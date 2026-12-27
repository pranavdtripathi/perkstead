import { Form, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getSettings, updateSettings } from "../loyalty/settings.server";
import { isRecent } from "../loyalty/signals.server";
import { publishConfig } from "../loyalty/config.server";
import { pointsToMoney } from "../loyalty/math";
import { ConfirmModal, EmptyState, Metric, MetricGrid, formatDate, formatMoney, formatPoints, ledgerTone, useActionToast, useBusy } from "../admin/ui";
import { LEDGER_LABELS } from "../loyalty/defaults";

const DAY = 86400000;

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const settings = await getSettings(shop);
  const since = new Date(Date.now() - 30 * DAY);

  const [
    memberAgg,
    signedIn,
    issued30,
    redeemed30,
    codesIssued,
    codesUsed,
    rewardOrders,
    buyers,
    repeatBuyers,
    tiers,
    tierCounts,
    recent,
    rewardsActive,
    lastCron,
  ] = await Promise.all([
    prisma.member.aggregate({
      where: { shop, excluded: false },
      _count: true,
      _sum: { balance: true, pending: true, lifetimeEarned: true, lifetimeSpent: true },
    }),
    prisma.member.count({ where: { shop, signedInAt: { not: null } } }),
    prisma.ledgerEntry.aggregate({
      where: { shop, status: "AVAILABLE", points: { gt: 0 }, availableAt: { gte: since }, type: { not: "REDEMPTION_RESTORED" } },
      _sum: { points: true },
    }),
    prisma.ledgerEntry.aggregate({ where: { shop, type: "REDEMPTION", createdAt: { gte: since } }, _sum: { points: true } }),
    prisma.redemption.count({ where: { shop, createdAt: { gte: since }, status: { in: ["ISSUED", "USED", "EXPIRED"] } } }),
    prisma.redemption.count({ where: { shop, usedAt: { gte: since }, status: "USED" } }),
    prisma.loyaltyOrder.aggregate({
      where: { shop, paidAt: { gte: since }, NOT: { usedCodes: { isEmpty: true } } },
      _count: true,
      _sum: { eligibleAmount: true },
    }),
    prisma.member.count({ where: { shop, ordersCount: { gte: 1 } } }),
    prisma.member.count({ where: { shop, ordersCount: { gte: 2 } } }),
    prisma.tier.findMany({ where: { shop }, orderBy: { threshold: "asc" } }),
    prisma.member.groupBy({ by: ["tierId"], where: { shop, excluded: false }, _count: true }),
    prisma.ledgerEntry.findMany({
      where: { shop, NOT: { status: "CANCELLED" } },
      orderBy: { createdAt: "desc" },
      take: 8,
      include: { member: { select: { id: true, firstName: true, lastName: true, email: true } } },
    }),
    prisma.reward.count({ where: { shop, active: true } }),
    prisma.jobRun.findFirst({ where: { shop, kind: { startsWith: "birthdays:" } }, orderBy: { startedAt: "desc" } }),
  ]);

  const outstanding = memberAgg._sum.balance || 0;
  const lifetimeEarned = memberAgg._sum.lifetimeEarned || 0;
  const lifetimeSpent = memberAgg._sum.lifetimeSpent || 0;
  const storeHandle = shop.replace(".myshopify.com", "");

  return {
    shop,
    storeHandle,
    apiKey: process.env.SHOPIFY_API_KEY || "",
    live: settings.isLive,
    programName: settings.programName,
    currency: settings.currencyCode,
    stats: {
      members: memberAgg._count,
      signedIn,
      outstanding,
      liability: pointsToMoney(outstanding, settings.pointValue),
      pending: memberAgg._sum.pending || 0,
      issued30: issued30._sum.points || 0,
      redeemed30: Math.abs(redeemed30._sum.points || 0),
      redemptionRate: lifetimeEarned ? Math.round((lifetimeSpent / lifetimeEarned) * 100) : 0,
      codesIssued,
      codesUsed,
      rewardOrders: rewardOrders._count,
      rewardRevenue: rewardOrders._sum.eligibleAmount || 0,
      repeatRate: buyers ? Math.round((repeatBuyers / buyers) * 100) : 0,
    },
    tiers: tiers.map((t) => ({
      name: t.name,
      color: t.color,
      count: tierCounts.find((c) => c.tierId === t.id)?._count || 0,
    })),
    recent: recent.map((e) => ({
      id: e.id,
      memberId: e.member.id,
      name: [e.member.firstName, e.member.lastName].filter(Boolean).join(" ") || e.member.email || "Customer",
      type: e.type,
      label: LEDGER_LABELS[e.type],
      points: e.points,
      pending: e.status === "PENDING",
      date: e.createdAt,
    })),
    checklist: {
      rewardsActive,
      cronRunning: !!lastCron && Date.now() - new Date(lastCron.startedAt).getTime() < 2 * DAY,
      embed: isRecent(settings.signals?.embed, 14),
      page: isRecent(settings.signals?.page, 30),
      account: isRecent(settings.signals?.account, 60),
      integrations: isRecent(settings.signals?.judgeme, 60) || isRecent(settings.signals?.flow, 60),
    },
  };
}

export async function action({ request }) {
  const { session, admin } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "go-live" || intent === "pause") {
    await updateSettings(session.shop, { isLive: intent === "go-live" });
    await publishConfig(session.shop, admin).catch((err) => console.error("[club] publish failed", err.message));
    return { toast: intent === "go-live" ? "The club is live" : "The club is paused" };
  }
  if (intent === "publish") {
    await publishConfig(session.shop, admin);
    return { toast: "Storefront settings refreshed" };
  }
  return { error: "Unknown action" };
}

export default function Overview() {
  const data = useLoaderData();
  const result = useActionData();
  useActionToast(result);
  const busy = useBusy();
  const { stats } = data;
  const totalTiered = data.tiers.reduce((s, t) => s + t.count, 0) || 1;
  const editor = `https://admin.shopify.com/store/${data.storeHandle}/themes/current/editor`;
  const steps = [
    { done: data.checklist.rewardsActive > 0, title: "Set up rewards", href: "/app/rewards", text: `${data.checklist.rewardsActive} active now` },
    { done: data.checklist.embed, title: "Turn on the Rewards embed", href: `${editor}?context=apps`, external: true, text: "Theme editor, App embeds, Perkstead rewards" },
    { done: data.checklist.page, title: "Add the Club page", href: `${editor}?template=page`, external: true, text: "Create /pages/rewards and add the Club page section" },
    { done: data.checklist.account, title: "Add Rewards to customer accounts", href: `https://admin.shopify.com/store/${data.storeHandle}/settings/checkout`, external: true, text: "In the checkout and accounts editor, add the Rewards page to the menu" },
    { done: data.checklist.cronRunning, title: "Start the scheduled jobs", href: "/app/settings#integrations", text: "They unlock coins, expire them and send birthday gifts" },
    { done: data.checklist.integrations, title: "Connect Judge.me and Flow", href: "/app/settings#integrations", text: "Optional. Coins for reviews, and email or WhatsApp messages" },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const checklist = (
    <s-stack gap="base">
      <s-text color="subdued">
        {doneCount} of {steps.length} done
      </s-text>
      {steps.map((s) => (
        <ChecklistItem key={s.title} {...s} />
      ))}
      <s-text color="subdued">A step ticks itself after it's used once on your store. Visit the page, then reload this screen.</s-text>
      <Form method="post">
        <input type="hidden" name="intent" value="publish" />
        <s-button type="submit" variant="tertiary" loading={busy || undefined}>
          Refresh storefront settings
        </s-button>
      </Form>
    </s-stack>
  );

  return (
    <s-page heading={data.programName}>
      <s-button slot="secondary-actions" href="/app/members/export">Export members</s-button>
      {data.live ? (
        <s-button slot="secondary-actions" tone="critical" commandFor="pause-modal" command="--show">
          Pause club
        </s-button>
      ) : (
        <s-button slot="primary-action" variant="primary" commandFor="live-modal" command="--show">
          Go live
        </s-button>
      )}
      <ConfirmModal id="pause-modal" heading="Pause the club?" confirmLabel="Pause club" fields={{ intent: "pause" }} busy={busy}>
        Customers stop earning and can&apos;t use their coins until you go live again. Balances are kept.
      </ConfirmModal>
      <ConfirmModal id="live-modal" heading="Go live?" confirmLabel="Go live" fields={{ intent: "go-live" }} busy={busy} tone="auto">
        Every customer will start earning coins and see the rewards widget. {doneCount < steps.length ? `${steps.length - doneCount} setup steps aren't ticked yet. ` : ""}You can pause at any time.
      </ConfirmModal>

      {data.live ? null : (
        <s-section heading="Get ready to launch">
          <s-stack gap="base">
            <s-paragraph>
              The club isn&apos;t live. For now, only customers tagged <s-text type="strong">club-tester</s-text> earn coins and see the widget.
            </s-paragraph>
            {checklist}
          </s-stack>
        </s-section>
      )}

      <s-section heading="Last 30 days">
        <s-stack gap="large">
          <Metric
            lead
            label="Sales from orders that used a reward"
            value={formatMoney(stats.rewardRevenue, data.currency)}
            help={`${formatPoints(stats.rewardOrders)} ${stats.rewardOrders === 1 ? "order" : "orders"}`}
          />
          <s-divider />
          <MetricGrid>
            <Metric label="Coins issued" value={formatPoints(stats.issued30)} help="Unlocked and ready to spend" />
            <Metric label="Coins redeemed" value={formatPoints(stats.redeemed30)} />
            <Metric label="Rewards used" value={formatPoints(stats.codesUsed)} help={`${formatPoints(stats.codesIssued)} issued`} />
          </MetricGrid>
        </s-stack>
      </s-section>

      <s-section heading="All time">
        <MetricGrid min={240}>
          <Metric label="Members" value={formatPoints(stats.members)} help={`${formatPoints(stats.signedIn)} have signed in`} />
          <Metric label="Members who bought again" value={`${stats.repeatRate}%`} help="Of members with an order" />
          <Metric label="Unspent coins" value={formatMoney(stats.liability, data.currency)} help={`${formatPoints(stats.outstanding)} coins, plus ${formatPoints(stats.pending)} pending`} />
          <Metric label="Coins spent" value={`${stats.redemptionRate}%`} help="Of all coins ever earned" />
        </MetricGrid>
      </s-section>

      <s-section heading="Members by tier">
        <s-stack gap="base">
          {data.tiers.map((t) => {
            const pct = Math.round((t.count / totalTiered) * 100);
            return (
              <s-stack key={t.name} gap="small-200">
                <s-stack direction="inline" justifyContent="space-between">
                  <s-text type="strong">{t.name}</s-text>
                  <s-text color="subdued">
                    {formatPoints(t.count)} ({pct}%)
                  </s-text>
                </s-stack>
                <div aria-hidden="true" style={{ height: 8, background: "#ebebeb", borderRadius: 4, overflow: "hidden" }}>
                  <div style={{ width: `${pct}%`, height: "100%", background: t.color }} />
                </div>
              </s-stack>
            );
          })}
        </s-stack>
      </s-section>

      <s-section heading="Recent activity">
        {data.recent.length === 0 ? (
          <EmptyState figure="activity" title="No coins yet">
            Activity shows up here once members start earning.
          </EmptyState>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Member</s-table-header>
              <s-table-header>Activity</s-table-header>
              <s-table-header format="numeric">Coins</s-table-header>
              <s-table-header>Date</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {data.recent.map((r) => (
                <s-table-row key={r.id}>
                  <s-table-cell>
                    <s-link href={`/app/members/${r.memberId}`}>{r.name}</s-link>
                  </s-table-cell>
                  <s-table-cell>
                    <s-badge tone={r.pending ? "warning" : ledgerTone(r.type, r.points)}>
                      {r.pending ? `${r.label} (pending)` : r.label}
                    </s-badge>
                  </s-table-cell>
                  <s-table-cell>{r.points > 0 ? `+${formatPoints(r.points)}` : formatPoints(r.points)}</s-table-cell>
                  <s-table-cell>{formatDate(r.date, true)}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>

      {data.live && doneCount < steps.length ? (
        <s-section slot="aside" heading="Finish setting up">
          {checklist}
        </s-section>
      ) : null}
    </s-page>
  );
}

function ChecklistItem({ done, title, href, external, text }) {
  return (
    <s-grid gridTemplateColumns="20px 1fr" gap="small" alignItems="start">
      <s-icon type={done ? "check-circle-filled" : "circle"} tone={done ? "success" : "neutral"} accessibilityLabel={done ? "Done" : "To do"} />
      <s-stack gap="small-500">
        <s-link href={href} target={external ? "_blank" : undefined}>
          {title}
        </s-link>
        <s-text color="subdued">{text}</s-text>
      </s-stack>
    </s-grid>
  );
}
