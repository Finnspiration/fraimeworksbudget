import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { getRevenueAccounts } from '@/lib/budget-utils';
import type { PLRow } from '@/data/budget-constants';

export interface Customer {
  id: string;
  name: string;
  contact_email: string | null;
  notes: string | null;
  created_at: string;
}

export interface PipelineJob {
  id: string;
  customer_id: string;
  description: string;
  amount: number;
  probability: number;
  expected_payment_date: string;
  status: string;
  konto: number;
  notes: string | null;
  created_at: string;
}

export interface PipelineJobWithCustomer extends PipelineJob {
  customers: { name: string } | null;
}

export interface RevenueTransaction {
  id: number;
  dato: string | null;
  belob: number;
  konto: number;
  tekst: string | null;
  faktura: string | null;
  moms: string | null;
  source: string | null;
  customer_id: string | null;
  customers: { name: string } | null;
}

export function useCustomers() {
  return useQuery({
    queryKey: ['customers'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('customers')
        .select('*')
        .order('name');
      if (error) throw error;
      return data as Customer[];
    },
  });
}

export function usePipelineJobs() {
  return useQuery({
    queryKey: ['pipeline_jobs'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pipeline_jobs')
        .select('*, customers(name)')
        .order('expected_payment_date');
      if (error) throw error;
      return data as PipelineJobWithCustomer[];
    },
  });
}

export function useRevenueTransactions(activePL?: PLRow[]) {
  const revAccounts = activePL ? Array.from(getRevenueAccounts(activePL)).sort((a, b) => a - b) : [];
  return useQuery({
    queryKey: ['revenue_transactions', revAccounts],
    enabled: !activePL || revAccounts.length > 0,
    queryFn: async () => {
      let query = supabase
        .from('transactions')
        .select('id, dato, belob, konto, tekst, faktura, moms, source, customer_id, customers(name)')
        .lt('belob', 0)
        .order('dato', { ascending: false });
      if (revAccounts.length > 0) {
        query = query.in('konto', revAccounts);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data as RevenueTransaction[];
    },
  });
}

export function useAssignCustomerToTxn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, customer_id }: { id: number; customer_id: string | null }) => {
      const { error } = await supabase
        .from('transactions')
        .update({ customer_id })
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['revenue_transactions'] });
      qc.invalidateQueries({ queryKey: ['db_transactions'] });
    },
  });
}

export function useCreateCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (c: { name: string; contact_email?: string; notes?: string }) => {
      const { data, error } = await supabase.from('customers').insert(c).select().single();
      if (error) throw error;
      return data as Customer;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['customers'] }),
  });
}

export function useDeleteCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('customers').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      qc.invalidateQueries({ queryKey: ['pipeline_jobs'] });
    },
  });
}

export function useCreateJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (j: Omit<PipelineJob, 'id' | 'created_at'>) => {
      const { data, error } = await supabase.from('pipeline_jobs').insert(j).select('*, customers(name)').single();
      if (error) throw error;
      return data as PipelineJobWithCustomer;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pipeline_jobs'] }),
  });
}

export function useUpdateJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<PipelineJob> & { id: string }) => {
      const { error } = await supabase.from('pipeline_jobs').update(updates).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pipeline_jobs'] }),
  });
}

export function useDeleteJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('pipeline_jobs').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pipeline_jobs'] }),
  });
}
