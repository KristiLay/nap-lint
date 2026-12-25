# Recipes

## GitHub Pages, Vercel, Cloudflare or any other host

Add a job that builds the site and checks the result. It works the same for every host.

```yaml
name: Business details
on: [pull_request]
permissions:
  contents: read
jobs:
  nap-lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm ci
      - run: npm run build
      - uses: KristiLay/nap-lint@main
        with:
          path: dist
```

## Netlify, without GitHub Actions

Put the check into the build command in `netlify.toml`. A deploy with errors then stops, and the old version stays online.

```toml
[build]
  publish = "dist"
  command = "npm run build && npx -y github:KristiLay/nap-lint dist"
```

## Check the live site every week

This finds pages that a CMS or a plugin changed without a pull request.

```yaml
name: Weekly check of the live site
on:
  schedule:
    - cron: '17 9 * * 1'
  workflow_dispatch:
permissions:
  contents: read
jobs:
  nap-lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: KristiLay/nap-lint@main
        with:
          path: https://example.com
          max-pages: 200
```

## An old site with many problems

Turn the noisy rules into warnings first, and set the limit to today's number so that it cannot grow:

```json
{ "rules": { "phone-mismatch": "warn", "address-mismatch": "warn" } }
```

    npx github:KristiLay/nap-lint dist --max-warnings 37

Lower the number as you fix pages, then turn the rules back into errors.

## After a move

Before you change anything, list the old address under `former` in `nap-lint.json`. The list of errors is your list of pages to fix.
