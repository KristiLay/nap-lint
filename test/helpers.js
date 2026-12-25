import { lint, parseConfig } from '../src/index.js';

export const BUSINESS = {
  name: 'Lakeview Cleaning Co',
  telephone: '+1-330-555-0100',
  address: { streetAddress: '120 N Main St, Suite 4', addressLocality: 'Medina', addressRegion: 'OH', postalCode: '44256' },
};

export const schema = (extra = {}) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: BUSINESS.name,
    telephone: BUSINESS.telephone,
    address: { '@type': 'PostalAddress', ...BUSINESS.address },
    ...extra,
  })}</script>`;

export function check(html, config = BUSINESS) {
  const pages = typeof html === 'string' ? [{ path: 'index.html', html }] : Object.entries(html).map(([path, h]) => ({ path, html: h }));
  return lint(pages, config && parseConfig({ rules: { 'schema-missing': 'off' }, ...config }));
}

export const rules = (result) => result.findings.map((f) => f.rule);
