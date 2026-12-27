// Your deployed app URL. For `shopify app dev`, use the tunnel URL the CLI prints.
export const APP_URL = "https://your-app.example.com";

// Currency and locale of the store's program; the app sends them with each response.
let format = { currency: "USD", locale: "en-US" };

/** Calls the app with the extension's session token; throws with the server's message. */
export async function callApp(path, { method = "GET", body } = {}) {
  const token = await shopify.sessionToken.get();
  const res = await fetch(`${APP_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  const { currency, locale } = data.format || data.program || {};
  if (currency && locale) format = { currency, locale };
  return data;
}

export const pts = (n) => Number(n || 0).toLocaleString(format.locale);

export const money = (n) => {
  const value = Math.round(Number(n || 0) * 100) / 100;
  const whole = value % 1 === 0 ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {};
  return new Intl.NumberFormat(format.locale, { style: "currency", currency: format.currency, ...whole }).format(value);
};

export const date = (iso) =>
  iso ? new Date(iso).toLocaleDateString(format.locale, { day: "numeric", month: "short", year: "numeric" }) : "";
