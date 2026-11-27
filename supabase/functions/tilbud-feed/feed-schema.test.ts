import { FeedSchema } from './feed-schema.ts';

Deno.test('empty scope averages from Fraimeworkstilbud normalize to zero', () => {
  const parsed = FeedSchema.parse({ currency: 'DKK', amounts_exclude_vat: true, offers: [],
    scope_averages: [{ scope: 'program', count: 0, average_total_dkk: null }] });
  if (parsed.scope_averages[0].average_total_dkk !== 0) throw new Error('Empty average was not normalized');
});

Deno.test('feed rejects VAT-inclusive amounts rather than silently budgeting them as net', () => {
  const parsed = FeedSchema.safeParse({ currency: 'DKK', amounts_exclude_vat: false, offers: [], scope_averages: [] });
  if (parsed.success) throw new Error('VAT-inclusive feed must not be accepted');
});

Deno.test('feed strips undocumented fields from responses', () => {
  const parsed = FeedSchema.parse({ currency: 'DKK', amounts_exclude_vat: true, offers: [], scope_averages: [], internal_only: 'not forwarded' });
  if ('internal_only' in parsed) throw new Error('Undocumented fields were forwarded');
});