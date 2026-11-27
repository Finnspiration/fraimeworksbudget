import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { TilbudFeed } from '@/lib/tilbud-utils';

async function readFunctionError(error: unknown): Promise<string> {
  const fallback = 'Kunne ikke hente tilbud fra Fraimeworkstilbud. Prøv igen.';
  const context = (error as { context?: Response })?.context;
  if (context && typeof context.json === 'function') {
    try {
      const body = await context.json() as { error?: string };
      if (body?.error) return body.error;
    } catch {
      // Use the Danish fallback below when the response has no JSON body.
    }
  }
  return fallback;
}

export function useTilbudFeed(enabled: boolean) {
  const query = useQuery({
    queryKey: ['tilbud_feed'],
    enabled,
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('tilbud-feed', { body: {} });
      if (error) throw new Error(await readFunctionError(error));
      return data as TilbudFeed;
    },
  });

  return {
    ...query,
    offers: query.data?.offers || [],
    scopeAverages: query.data?.scope_averages || [],
    lastFetchedAt: query.dataUpdatedAt ? new Date(query.dataUpdatedAt) : null,
  };
}
