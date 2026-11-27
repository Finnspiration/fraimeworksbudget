import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { FeedSchema } from './feed-schema.ts';

const DEFAULT_FEED_URL = 'https://project--9a82526a-4a70-40da-b37e-906f2dd2b8e9.lovable.app/api/public/budget-feed';
const FETCH_TIMEOUT_MS = 15000;


function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST' && req.method !== 'GET') return json({ error: 'Metoden er ikke tilladt.' }, 405);

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !anonKey || !serviceKey) return json({ error: 'Backend-konfigurationen mangler.' }, 500);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Du skal være logget ind for at hente tilbud.' }, 401);
  const userClient = createClient(supaUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: claims, error: authError } = await userClient.auth.getClaims(authHeader.replace('Bearer ', ''));
  const uid = claims?.claims?.sub;
  if (authError || !uid) return json({ error: 'Din session er ikke gyldig. Log ind igen.' }, 401);

  const admin = createClient(supaUrl, serviceKey);
  const { data: approved, error: approvalError } = await admin.rpc('is_approved', { _user_id: uid });
  if (approvalError || !approved) return json({ error: 'Din bruger er ikke godkendt til at hente tilbud.' }, 403);

  const token = Deno.env.get('BUDGET_FEED_TOKEN');
  if (!token) return json({ error: 'BUDGET_FEED_TOKEN mangler. Tilføj nøglen under Project Settings → Secrets.' }, 500);
  const feedUrl = Deno.env.get('TILBUD_FEED_URL') || DEFAULT_FEED_URL;
  try {
    const parsedUrl = new URL(feedUrl);
    if (parsedUrl.protocol !== 'https:') return json({ error: 'TILBUD_FEED_URL skal bruge https.' }, 500);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(parsedUrl, {
        method: 'GET',
        headers: { 'x-budget-feed-token': token, 'Accept': 'application/json' },
        redirect: 'error',
        signal: controller.signal,
      });

    if (response.status === 401 || response.status === 403) {
      return json({ error: `Tilbuds-appen afviste adgangen (${response.status}). Kontrollér BUDGET_FEED_TOKEN.` }, 502);
    }
    if (!response.ok) return json({ error: `Kunne ikke hente tilbud fra Fraimeworkstilbud (HTTP ${response.status}).` }, 502);

    const parsed = FeedSchema.safeParse(await response.json());
    if (!parsed.success) {
      return json({ error: 'Tilbuds-appen returnerede et ugyldigt dataformat.' }, 502);
    }
    if (parsed.data.currency.toUpperCase() !== 'DKK') return json({ error: 'Tilbuds-appen returnerede en anden valuta end DKK.' }, 502);
    return json(parsed.data);
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return json({ error: 'Tilbuds-appen svarede ikke inden for 15 sekunder. Prøv igen.' }, 504);
    }
    return json({ error: 'Kunne ikke kontakte Fraimeworkstilbud. Prøv igen om et øjeblik.' }, 502);
  }
});
