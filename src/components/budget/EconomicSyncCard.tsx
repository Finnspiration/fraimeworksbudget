import { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { fmtDec } from '@/lib/budget-utils';
import { MONTHS, type PLRow, type LiquidityConfig } from '@/data/budget-constants';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { RefreshCw, Play, CheckCircle2, RotateCcw, AlertCircle, FileDiff } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import logoImg from '@/assets/logo.png';

interface CompRow { konto: number; m: number; excelSum: number; apiSum: number; excelN: number; apiN: number; }
interface BankBalanceRow { m: number; flow: number; apiBalance: number; computedBalance: number; }
interface UnmatchedLink { id: number; dato: string; bilag: string | null; konto: number; belob: number; tekst: string | null; kunde: boolean; fremtidig: boolean; }
interface LinksReport { total: number; matched: number; unmatched: UnmatchedLink[]; }
interface EcoAccount { nr: number; name: string; type: string; moms: string; }

interface Props {
  activePL: PLRow[];
  liquidityConfig: LiquidityConfig;
  setLiquidityConfig: (v: LiquidityConfig) => void;
}

export default function EconomicSyncCard({ activePL, liquidityConfig, setLiquidityConfig }: Props) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [onlyDiffs, setOnlyDiffs] = useState(true);
  const [ecoAccounts, setEcoAccounts] = useState<EcoAccount[] | null>(null);
  const [confirmAction, setConfirmAction] = useState<'apply' | 'undo' | null>(null);
  const [driftInput, setDriftInput] = useState<string>(() => {
    const list = liquidityConfig.driftskontoKonti;
    return list && list.length > 0 ? list.join(', ') : '5820';
  });

  const saveDriftskonto = () => {
    const nums = driftInput
      .split(/[,;\s]+/)
      .map(s => Number(s.trim()))
      .filter(n => Number.isInteger(n) && n > 0);
    const next = nums.length > 0 ? nums : [5820];
    setDriftInput(next.join(', '));
    setLiquidityConfig({ ...liquidityConfig, driftskontoKonti: next });
    toast({ title: 'FraimeWorks · e-conomic', description: `Driftskonto gemt: ${next.join(', ')}` });
  };

  const { data: runs = [] } = useQuery({
    queryKey: ['economic_sync_runs'],
    queryFn: async () => {
      const { data, error } = await supabase.from('economic_sync_runs').select('*').order('started_at', { ascending: false }).limit(10);
      if (error) throw error;
      return data || [];
    },
  });

  const { data: backupCount = 0 } = useQuery({
    queryKey: ['economic_backup_count'],
    queryFn: async () => {
      const { count } = await supabase.from('transactions_backup_excel').select('*', { count: 'exact', head: true });
      return count ?? 0;
    },
  });

  const { data: draftStats = { count: 0, latestDate: null as string | null } } = useQuery({
    queryKey: ['economic_draft_stats'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select('dato')
        .eq('source', 'economic_draft')
        .order('dato', { ascending: false });
      if (error) throw error;
      const rows = data || [];
      return { count: rows.length, latestDate: rows[0]?.dato ?? null };
    },
  });

  const latestSync = runs.find(r => (r.mode === 'sync' || r.mode === 'nightly') && r.status === 'ok');
  const activeApplied = runs.find(r => r.applied_at && !r.undone_at);
  const pendingDryRun = runs.find(r => r.mode === 'dry_run' && r.status === 'ok' && !r.applied_at);

  const acctMap = useMemo(() => {
    const m = new Map<number, { lbl: string; moms: string }>();
    for (const r of activePL) if ((r.t === 'acct' || r.t === 'bal') && r.nr) m.set(r.nr, { lbl: r.lbl || '', moms: r.moms || '' });
    return m;
  }, [activePL]);

  const invoke = async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    try {
      const { data, error } = await supabase.functions.invoke('economic-sync', { body });
      if (error) {
        let detail = error.message;
        try {
          const ctx = (error as { context?: Response }).context;
          if (ctx) {
            const parsed = await ctx.json();
            if (parsed?.error) detail = typeof parsed.error === 'string' ? parsed.error : JSON.stringify(parsed.error);
          }
        } catch { /* fall back to error.message */ }
        throw new Error(detail);
      }
      if (data?.error) throw new Error(data.error);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['economic_sync_runs'] }),
        qc.invalidateQueries({ queryKey: ['economic_backup_count'] }),
        qc.invalidateQueries({ queryKey: ['economic_draft_stats'] }),
        qc.invalidateQueries({ queryKey: ['db_transactions'] }),
        qc.invalidateQueries({ queryKey: ['revenue_transactions'] }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
        qc.invalidateQueries({ queryKey: ['db_settings'] }),
        qc.invalidateQueries({ queryKey: ['future_expenses'] }),
      ]);
      return data;
    } catch (e: any) {
      toast({ title: 'FraimeWorks · e-conomic', description: e?.message || 'Noget gik galt', variant: 'destructive' });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const handleDryRun = async () => {
    const res = await invoke({ mode: 'dry_run' }, 'dry_run');
    if (res) toast({ title: 'FraimeWorks · e-conomic', description: `Prøvekørsel klar: ${res.fetched} posteringer hentet fra e-conomic.` });
  };

  const handleApply = async () => {
    if (!pendingDryRun) return;
    setConfirmAction(null);
    const res = await invoke({ mode: 'apply', run_id: pendingDryRun.id }, 'apply');
    if (res) toast({ title: 'FraimeWorks · e-conomic', description: `Erstattet: ${res.added} posteringer indsat, ${res.removedExcel} Excel-rækker arkiveret.` });
  };

  const handleSyncNow = async () => {
    const res = await invoke({ mode: 'sync' }, 'sync');
    if (res) {
      const draftPart = typeof res.draftCount === 'number'
        ? ` · Ikke bogført: ${res.draftCount}${res.draftLatestDate ? ` (til ${res.draftLatestDate})` : ''}`
        : '';
      toast({ title: 'FraimeWorks · e-conomic', description: `Synkroniseret: ${res.added} nye, ${res.updated} opdateret, ${res.deleted} fjernet.${draftPart}` });
    }
  };

  const handleUndo = async () => {
    setConfirmAction(null);
    const res = await invoke({ mode: 'undo' }, 'undo');
    if (res) toast({ title: 'FraimeWorks · e-conomic', description: `Gendannet ${res.restored} Excel-posteringer.` });
  };

  const handleCompareAccounts = async () => {
    const res = await invoke({ mode: 'accounts' }, 'accounts');
    if (res?.accounts) setEcoAccounts(res.accounts);
  };

  const rawComp = pendingDryRun?.comparison as unknown as (CompRow[] | { rows?: CompRow[]; bankBalance?: BankBalanceRow[]; bankAccounts?: number[] } | null);
  const allCompRows: CompRow[] = Array.isArray(rawComp) ? rawComp : (rawComp?.rows || []);
  const bankBalance: BankBalanceRow[] = Array.isArray(rawComp) ? [] : (rawComp?.bankBalance || []);
  const compBankAccounts: number[] = Array.isArray(rawComp) ? [5820] : (rawComp?.bankAccounts || [5820]);
  const compRows = allCompRows.filter(
    r => !onlyDiffs || Math.abs(r.apiSum - r.excelSum) >= 0.01 || r.apiN !== r.excelN
  );
  const links = pendingDryRun?.links as unknown as LinksReport | null;

  const accountDiffs = useMemo(() => {
    if (!ecoAccounts) return [];
    return ecoAccounts.filter(a => {
      const local = acctMap.get(a.nr);
      return !local || local.lbl !== a.name || (a.moms && local.moms !== a.moms);
    });
  }, [ecoAccounts, acctMap]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold flex items-center justify-between gap-2 flex-wrap">
          <span className="flex items-center gap-2"><RefreshCw className="h-4 w-4" />e-conomic synkronisering (2026+)</span>
          <span className="text-xs font-normal text-muted-foreground">
            {latestSync?.finished_at
              ? `Sidst synkroniseret: ${new Date(latestSync.finished_at).toLocaleString('da-DK')} · ${latestSync.added} nye, ${latestSync.updated} opdateret`
              : activeApplied?.applied_at
                ? `Aktiveret: ${new Date(activeApplied.applied_at).toLocaleString('da-DK')} · synkroniserer kl. 02:30`
                : 'Ikke aktiveret endnu – kør prøvekørsel først'}
            {draftStats.count > 0 && (
              <> · Ikke bogført i kassekladden: {draftStats.count} posteringer{draftStats.latestDate ? `, til ${draftStats.latestDate}` : ''}</>
            )}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Omsætning og leverandøromkostninger fra e-conomic tæller på <strong>fakturadato</strong> (ikke betalingsdato).
          Natlig synkronisering kører automatisk kl. 02:30 dansk tid, når prøvekørslen er godkendt.
        </p>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="eco-drift-konto" className="font-medium text-muted-foreground">Driftskonto (kontonr.):</label>
          <Input
            id="eco-drift-konto"
            value={driftInput}
            onChange={e => setDriftInput(e.target.value)}
            onBlur={saveDriftskonto}
            placeholder="5820"
            className="h-8 w-36 text-xs font-mono"
          />
          <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={saveDriftskonto}>Gem</Button>
          <span className="text-muted-foreground">
            Driftskonto primo: <strong className="font-mono text-foreground">{fmtDec(Number(liquidityConfig.primoSaldo ?? 0))} kr.</strong>
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {!activeApplied && (
            <Button size="sm" variant="outline" onClick={handleDryRun} disabled={!!busy}>
              <Play className="h-3.5 w-3.5 mr-1" />{busy === 'dry_run' ? 'Henter...' : 'Kør prøvekørsel'}
            </Button>
          )}
          {pendingDryRun && !activeApplied && (
            <Button size="sm" onClick={() => setConfirmAction('apply')} disabled={!!busy}>
              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />{busy === 'apply' ? 'Erstatter...' : 'Godkend og erstat'}
            </Button>
          )}
          {activeApplied && (
            <Button size="sm" onClick={handleSyncNow} disabled={!!busy}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" />{busy === 'sync' ? 'Synkroniserer...' : 'Hent fra e-conomic nu'}
            </Button>
          )}
          {activeApplied && backupCount > 0 && (
            <Button size="sm" variant="outline" onClick={() => setConfirmAction('undo')} disabled={!!busy}>
              <RotateCcw className="h-3.5 w-3.5 mr-1" />Fortryd ({backupCount} Excel-rækker i backup)
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={handleCompareAccounts} disabled={!!busy}>
            <FileDiff className="h-3.5 w-3.5 mr-1" />Sammenlign kontoplan med e-conomic
          </Button>
        </div>

        {pendingDryRun && !activeApplied && (
          <div className="space-y-3 rounded-lg border p-3 bg-muted/20">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium">
                Prøvekørsel ({pendingDryRun.fetched} posteringer) · Driftskonto primo: {fmtDec(Number(pendingDryRun.prev_primo ?? 0))} →{' '}
                {pendingDryRun.new_primo != null ? fmtDec(Number(pendingDryRun.new_primo)) : 'uændret (ingen driftskonto valgt)'}
              </span>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={onlyDiffs} onChange={e => setOnlyDiffs(e.target.checked)} />
                Vis kun forskelle
              </label>
            </div>

            {links && (
              <div className="text-xs flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-muted-foreground" />
                <div>
                  Links (kunde + fremtidige udgifter): <strong>{links.matched} af {links.total}</strong> matches overføres automatisk.
                  {links.unmatched.length > 0 && (
                    <ul className="mt-1 list-disc pl-4 space-y-0.5 text-muted-foreground">
                      {links.unmatched.map(u => (
                        <li key={u.id}>
                          {u.dato} · konto {u.konto} · bilag {u.bilag || '–'} · {fmtDec(u.belob)} ({u.tekst || '–'})
                          {u.kunde ? ' [kunde]' : ''}{u.fremtidig ? ' [fremtidig udgift]' : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {bankBalance.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-medium">
                  Driftskonto ({compBankAccounts.join(', ')}) ultimo saldo pr. måned (faktisk kontantbevægelse fra e-conomic vs. beregnet i Likviditet):
                </div>
                <div className="overflow-auto rounded border bg-background">
                  <table className="w-full text-xs">
                    <thead className="bg-muted">
                      <tr>
                        <th className="text-left p-1.5">Række</th>
                        {bankBalance.map(b => <th key={b.m} className="text-right p-1.5">{MONTHS[b.m - 1]}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-t">
                        <td className="p-1.5 text-muted-foreground">Bevægelse ({compBankAccounts.join(', ')})</td>
                        {bankBalance.map(b => <td key={b.m} className="p-1.5 text-right font-mono">{fmtDec(b.flow)}</td>)}
                      </tr>
                      <tr className="border-t">
                        <td className="p-1.5 font-medium">e-conomic saldo</td>
                        {bankBalance.map(b => <td key={b.m} className="p-1.5 text-right font-mono">{fmtDec(b.apiBalance)}</td>)}
                      </tr>
                      <tr className="border-t">
                        <td className="p-1.5 font-medium">Beregnet Likviditet</td>
                        {bankBalance.map(b => <td key={b.m} className="p-1.5 text-right font-mono">{fmtDec(b.computedBalance)}</td>)}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="max-h-72 overflow-auto rounded border bg-background">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted">
                  <tr>
                    <th className="text-left p-1.5">Konto</th>
                    <th className="text-left p-1.5">Md</th>
                    <th className="text-right p-1.5">Excel sum</th>
                    <th className="text-right p-1.5">API sum</th>
                    <th className="text-right p-1.5">Forskel</th>
                    <th className="text-right p-1.5">Rækker (E/A)</th>
                  </tr>
                </thead>
                <tbody>
                  {compRows.length === 0 ? (
                    <tr><td colSpan={6} className="p-3 text-center text-muted-foreground">Ingen forskelle fundet.</td></tr>
                  ) : compRows.map(r => {
                    const diff = r.apiSum - r.excelSum;
                    return (
                      <tr key={`${r.konto}-${r.m}`} className={Math.abs(diff) >= 0.01 ? 'bg-destructive/5 border-t' : 'border-t'}>
                        <td className="p-1.5 font-mono">{r.konto} {acctMap.get(r.konto)?.lbl || ''}</td>
                        <td className="p-1.5">{MONTHS[r.m - 1] || r.m}</td>
                        <td className="p-1.5 text-right font-mono">{fmtDec(r.excelSum)}</td>
                        <td className="p-1.5 text-right font-mono">{fmtDec(r.apiSum)}</td>
                        <td className="p-1.5 text-right font-mono font-medium">{fmtDec(diff)}</td>
                        <td className="p-1.5 text-right font-mono">{r.excelN}/{r.apiN}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {ecoAccounts && (
          <div className="space-y-2 rounded-lg border p-3 bg-muted/20">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">Kontoplan-sammenligning (skrivebeskyttet): {accountDiffs.length} afvigelser ud af {ecoAccounts.length} konti i e-conomic</span>
              <Button size="sm" variant="ghost" onClick={() => setEcoAccounts(null)}>Luk</Button>
            </div>
            <div className="max-h-56 overflow-auto rounded border bg-background">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted">
                  <tr>
                    <th className="text-left p-1.5">Nr</th>
                    <th className="text-left p-1.5">e-conomic navn</th>
                    <th className="text-left p-1.5">Lokal kontoplan</th>
                    <th className="text-left p-1.5">Moms (e-c / lokal)</th>
                  </tr>
                </thead>
                <tbody>
                  {accountDiffs.slice(0, 100).map(a => {
                    const local = acctMap.get(a.nr);
                    return (
                      <tr key={a.nr} className="border-t">
                        <td className="p-1.5 font-mono">{a.nr}</td>
                        <td className="p-1.5">{a.name}</td>
                        <td className="p-1.5 text-muted-foreground">{local ? local.lbl : 'Mangler lokalt'}</td>
                        <td className="p-1.5 font-mono">{a.moms || '–'} / {local?.moms || '–'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </CardContent>

      <AlertDialog open={confirmAction !== null} onOpenChange={open => { if (!open) setConfirmAction(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <div className="flex items-center gap-2 mb-1">
              <img src={logoImg} alt="FraimeWorks" className="h-5 w-auto" />
              <span className="text-xs font-medium text-muted-foreground">FraimeWorks · e-conomic</span>
            </div>
            <AlertDialogTitle>
              {confirmAction === 'apply' ? 'Godkend og erstat 2026-posteringer?' : 'Fortryd skift til e-conomic?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction === 'apply'
                ? 'Alle 2026 Excel-posteringer erstattes med data fra e-conomic. Der gemmes automatisk en backup, så du altid kan fortryde.'
                : 'Skiftet til e-conomic fortrydes, og de gemte Excel-posteringer samt tidligere primo-saldo gendannes.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuller</AlertDialogCancel>
            <AlertDialogAction onClick={confirmAction === 'apply' ? handleApply : handleUndo}>
              {confirmAction === 'apply' ? 'Godkend og erstat' : 'Gendan Excel-posteringer'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}