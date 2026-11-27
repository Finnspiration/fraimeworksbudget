import { z } from 'npm:zod@3.25.76';

const OfferSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  title: z.string(),
  status: z.enum(['sendt', 'accepteret']),
  updated_at: z.string(),
  customer_name: z.string().nullable().optional(),
  engagement: z.object({
    id: z.union([z.string(), z.number()]).transform(String),
    title: z.string(),
    current_step: z.union([z.string(), z.number()]).nullable().optional(),
  }).nullable().optional(),
  latest_version: z.object({
    version_no: z.number(),
    scope: z.enum(['indgang', 'intensiv', 'program']),
    months: z.number().nullable().optional(),
    start_date: z.string().nullable().optional(),
    total_dkk: z.number(),
  }).nullable().optional(),
  invoices_planned: z.array(z.object({
    milestone: z.string().nullable().optional(),
    amount_dkk: z.number(),
    due_date: z.string().nullable().optional(),
    invoiced: z.boolean(),
  })).default([]),
});

export const FeedSchema = z.object({
  currency: z.string(),
  amounts_exclude_vat: z.literal(true),
  offers: z.array(OfferSchema),
  scope_averages: z.array(z.object({
    scope: z.enum(['indgang', 'intensiv', 'program']),
    count: z.number(),
    average_total_dkk: z.number().nullable().transform(value => value ?? 0),
  })).default([]),
});

