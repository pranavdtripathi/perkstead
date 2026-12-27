import { useState } from "react";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import resetCss from "@astryxdesign/core/reset.css?url";
import astryxCss from "@astryxdesign/core/astryx.css?url";
import themeCss from "@astryxdesign/theme-neutral/theme.css?url";
import loginCss from "./login.css?url";
import { login } from "../../shopify.server";
import { loginErrorMessage } from "./error.server";

// The one screen outside the Shopify admin, so it can't use Shopify's own components.
// Linked here, these styles load on this route only.
export const links = () => [resetCss, astryxCss, themeCss, loginCss].map((href) => ({ rel: "stylesheet", href }));

export const meta = () => [{ title: "Log in to Perkstead" }];

export const loader = async ({ request }) => {
  const errors = loginErrorMessage(await login(request));

  return { errors };
};

export const action = async ({ request }) => {
  const errors = loginErrorMessage(await login(request));

  return {
    errors,
  };
};

export default function Auth() {
  const loaderData = useLoaderData();
  const actionData = useActionData();
  const [shop, setShop] = useState("");
  const busy = useNavigation().state !== "idle";
  const { errors } = actionData || loaderData;

  return (
    <Theme theme={neutralTheme} mode="light">
      <main className="login">
        <Form method="post" className="login__form">
          <div>
            <h1 className="login__title">Log in to Perkstead</h1>
            <p className="login__text">Enter your store&apos;s address. You&apos;ll confirm it in Shopify.</p>
          </div>
          <TextInput
            htmlName="shop"
            label="Store address"
            placeholder="your-store.myshopify.com"
            size="lg"
            value={shop}
            onChange={setShop}
            autoComplete="on"
            status={errors.shop ? { type: "error", message: errors.shop } : undefined}
          />
          <Button type="submit" variant="primary" size="lg" label="Log in" isLoading={busy} />
        </Form>
      </main>
    </Theme>
  );
}
