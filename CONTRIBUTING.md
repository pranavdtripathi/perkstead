# Contributing

Bug reports, fixes and ideas are welcome. For anything large, open an issue first so we can agree on the approach.

1. Fork the repo and create a branch.
2. Run `pnpm install` and `pnpm prisma generate`.
3. Make your change. Anything that moves coins needs a test in `tests/engine.test.js`.
4. Run `pnpm test`, `pnpm lint` and `pnpm build`.
5. Open a pull request saying what changed and why.

Tests run on in-process Postgres. To use a real server, migrate an empty database and set `TEST_DATABASE_URL`.
The tests delete everything in it, so never point it at a database you care about.

Never commit `.env` files, access tokens or customer data.
