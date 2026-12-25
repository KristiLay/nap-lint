# nap-lint

[![CI](https://github.com/KristiLay/nap-lint/actions/workflows/ci.yml/badge.svg)](https://github.com/KristiLay/nap-lint/actions/workflows/ci.yml)

Checks that a business website shows one **n**ame, **a**ddress and **p**hone everywhere. Command line tool and GitHub Action, no dependencies.

A business moves or changes its number. The contact page gets fixed. The footer of an old landing page, the meta description and the structured data do not, and customers and search engines see two different businesses. nap-lint finds those leftovers before the site goes live.

## Try it

You need Node 20 or newer. Point it at the folder with your built HTML, or at a live site:

    npx github:KristiLay/nap-lint dist
    npx github:KristiLay/nap-lint https://example.com

This is what it says about the [example in this repository](examples/moved-business):

    contact.html
      8:6    error  address in the page text: ZIP code is 44265, expected 44256
      9:15   error  (330) 555-0110 in a tel: link is not the business phone ((330) 555-0100)
      9:15   error  link shows (330) 555-0100 but dials (330) 555-0110
      10:33  error  old address "9 Oak Ct, Apt 2" is still in the page text

Different spellings of the same thing are fine: `120 N Main St, Suite 4` equals `120 North Main Street, Ste. 4`, and `(330) 555-0100` equals `+1 330.555.0100`.

## Use it in GitHub Actions

Problems show up as annotations on the pull request.

```yaml
- run: npm run build
- uses: KristiLay/nap-lint@v0.1.0
  with:
    path: dist
```

Inputs: `path`, `config`, `max-warnings`, `max-pages`.

## Config

Without a config, nap-lint takes the details that most of the site's own LocalBusiness data agrees on. That finds pages that disagree with each other, but not a mistake that is everywhere. So write the right details down once, in `nap-lint.json`:

    npx github:KristiLay/nap-lint dist --init

```json
{
  "name": "Lakeview Cleaning Co",
  "telephone": "+1-330-555-0100",
  "address": {
    "streetAddress": "120 N Main St, Suite 4",
    "addressLocality": "Medina",
    "addressRegion": "OH",
    "postalCode": "44256"
  },
  "former": {
    "name": "Lake Cleaners",
    "telephone": "330-555-0111",
    "address": "9 Oak Ct, Apt 2"
  },
  "allow": { "telephone": ["800-321-6742"] },
  "ignore": ["drafts/**"],
  "rules": { "tel-format": "off" }
}
```

- `former`: details that must not appear any more.
- `allow.telephone`: other numbers that may appear, such as a partner's.
- `locations`: a list of `{ name, telephone, address }`, for a business with several offices. Use it instead of the three top keys.
- `name`, `telephone` and everything under `former` and `allow` take one value or a list.

To skip one part of a page, put `<!-- nap-lint-ignore-start -->` and `<!-- nap-lint-ignore-end -->` around it.

## Rules

| Rule | Default | Finds |
| --- | --- | --- |
| `phone-mismatch` | error | a phone number that is not the business's |
| `tel-text-mismatch` | error | a link that shows one number and dials another |
| `tel-format` | warn | a `tel:` link without a country code or with characters a phone cannot dial |
| `address-mismatch` | error | the right street with the wrong unit, ZIP code, city or street type |
| `address-incomplete` | warn | the right street without its unit |
| `former-value` | error | an old name, phone or address |
| `schema-json` | error | JSON-LD that does not parse |
| `schema-missing` | warn | a site with no LocalBusiness JSON-LD at all |
| `schema-required` | error | LocalBusiness without `name` or `address` |
| `schema-mismatch` | error | JSON-LD that disagrees with the business details |
| `schema-hours` | warn | opening hours in the wrong format |
| `schema-recommended` | off | LocalBusiness without `telephone`, `url`, `geo` or opening hours |

It looks at the page text, titles, meta descriptions, `alt` and `aria-label`, `tel:` links and JSON-LD.

## Limits

- It reads HTML and does not run JavaScript, so text that a script adds later is not checked.
- Address and phone-in-text checks are built for the United States and Canada. Numbers from other countries are found when they start with `+`. ZIP code checks are US only.
- A completely different street is not reported unless you list it under `former`.
- It does not check your Google Business Profile or directories, only your site.

## From JavaScript

```js
import { lint, readFolder, parseConfig } from 'nap-lint';

const result = lint(await readFolder('dist'), parseConfig({ telephone: '+1-330-555-0100' }));
console.log(result.errors, result.findings);
```

## Contributing

False alarms are the most useful thing to report. See [CONTRIBUTING.md](CONTRIBUTING.md).

[MIT](LICENSE)
