import { LoginErrorType } from "@shopify/shopify-app-react-router/server";

export function loginErrorMessage(loginErrors) {
  if (loginErrors?.shop === LoginErrorType.MissingShop) {
    return { shop: "Enter your store address" };
  } else if (loginErrors?.shop === LoginErrorType.InvalidShop) {
    return { shop: "That doesn't look like a Shopify store address. It ends in .myshopify.com" };
  }

  return {};
}
