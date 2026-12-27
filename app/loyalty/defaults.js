// Starting values for a new shop. Everything here is editable from the admin.

// Purchase earn rate, coin value and redemption rules live on ProgramSettings.
// Out of the box 100 coins = 1 unit of the store's currency, and members earn
// 3 coins per unit spent (3% back). Amounts below are in coins.

export const DEFAULT_EARN_RULES = {
  purchase: { enabled: true },
  signup: { enabled: true, points: 100 },
  birthdaySetup: { enabled: true, points: 50 },
  birthday: { enabled: true, points: 500, daysBefore: 3 },
  review: { enabled: true, points: 50, minWords: 20, requireVerifiedBuyer: true },
  photoReview: { enabled: true, points: 100 },
  referral: { enabled: true, referrerPoints: 500, friendPoints: 500, monthlyCap: 10 },
  // Every Nth order (after its return window) inside `windowDays` earns a bonus.
  streak: { enabled: true, points: 250, orders: 3, windowDays: 90 },
  instagram: { enabled: false, points: 50, handle: "yourstore" },
  newsletter: { enabled: false, points: 50 },
};

// Copy here avoids exact amounts: the storefront fills those in from the settings.
export const DEFAULT_WIDGET = {
  accent: "#0F766E",
  launcherLabel: "Rewards",
  launcherPosition: "right",
  showLauncher: true,
  guestHeadline: "Earn rewards on every order",
  guestBody: "Join free, collect coins when you shop and spend them on your next order.",
  clubPageUrl: "/pages/rewards",
  faq: [
    {
      q: "When do I get coins for an order?",
      a: "They show as pending straight away and unlock after your order is delivered and the return window has passed.",
    },
    {
      q: "How do I use my coins?",
      a: "In your cart, tap Use coins and choose how many to spend. The cart shows the minimum order and the most you can use.",
    },
    {
      q: "Do coins expire?",
      a: "If your coins have an expiry date, it's shown in your activity. We remind you before they expire.",
    },
    {
      q: "How do tiers work?",
      a: "Your tier depends on how much you spend. Orders count once their return window has passed.",
    },
  ],
};

export const DEFAULT_TIERS = [
  {
    name: "Silver",
    threshold: 0,
    multiplier: 1,
    color: "#94A3B8",
    perks: ["Coins on every order", "Birthday coins", "Order-streak bonus"],
  },
  {
    name: "Gold",
    threshold: 250,
    multiplier: 1.25,
    color: "#CA8A04",
    perks: ["1.25x coins on every order", "Birthday coins", "Order-streak bonus"],
  },
  {
    name: "Platinum",
    threshold: 750,
    multiplier: 1.5,
    color: "#334155",
    perks: ["1.5x coins on every order", "Birthday coins", "Order-streak bonus"],
  },
];

// Coins are spent from the cart, so there are no code rewards by default.
// Staff can add them (e.g. free shipping) in Rewards & tiers.
export const DEFAULT_REWARDS = [];

export const EARN_RULE_META = {
  purchase: { title: "Shop", ledgerType: "PURCHASE" },
  signup: { title: "Create an account", ledgerType: "SIGNUP" },
  birthdaySetup: { title: "Add your birthday", ledgerType: "BIRTHDAY_SETUP" },
  birthday: { title: "Birthday gift", ledgerType: "BIRTHDAY" },
  review: { title: "Write a review", ledgerType: "REVIEW" },
  photoReview: { title: "Review with a photo", ledgerType: "REVIEW" },
  referral: { title: "Refer a friend", ledgerType: "REFERRAL_REFERRER" },
  streak: { title: "Order streak", ledgerType: "STREAK" },
  instagram: { title: "Follow on Instagram", ledgerType: "INSTAGRAM" },
  newsletter: { title: "Join the newsletter", ledgerType: "NEWSLETTER" },
};

export const LEDGER_LABELS = {
  PURCHASE: "Order",
  SIGNUP: "Welcome bonus",
  BIRTHDAY: "Birthday gift",
  BIRTHDAY_SETUP: "Added birthday",
  REVIEW: "Review",
  REFERRAL_REFERRER: "Referral",
  REFERRAL_FRIEND: "Referral welcome",
  INSTAGRAM: "Instagram follow",
  NEWSLETTER: "Newsletter",
  RETRO: "Welcome-back coins",
  ADJUSTMENT: "Adjustment",
  REDEMPTION: "Redeemed",
  REDEMPTION_RESTORED: "Coins returned",
  REFUND_REVERSAL: "Refund",
  EXPIRY: "Expired",
  STREAK: "Order streak bonus",
};
