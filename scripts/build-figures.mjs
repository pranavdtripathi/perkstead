// Rebuilds extensions/club-theme/assets/club-figures.js: the two Hairline line drawings the
// storefront uses, bundled on their own so shoppers only download them when one is shown.
// Run with `pnpm figures` after updating @lucasmarkes/hairline.
import { build } from "esbuild";

await build({
  stdin: { contents: 'export { basket, plot } from "@lucasmarkes/hairline";', resolveDir: process.cwd() },
  bundle: true,
  minify: true,
  format: "iife",
  globalName: "PerksteadFigures",
  legalComments: "none",
  banner: { js: "/* eslint-disable */\n/*! Line drawings from Hairline (https://github.com/lucasmarkes/hairline). MIT License, (c) Lucas Marques. */" },
  outfile: "extensions/club-theme/assets/club-figures.js",
});
