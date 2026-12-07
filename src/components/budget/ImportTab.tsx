import { useState, useMemo } from 'react';
import { fmtDec } from '@/lib/budget-utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandInput, CommandList, CommandEmpty, CommandItem, CommandGroup } from '@/components/ui/command';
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
import type { Transaction, PLRow, LiquidityConfig } from '@/data/budget-constants';
import { PL } from '@/data/budget-constants';
import { Trash2, Check, ArrowUpDown, ArrowUp, ArrowDown, Search, ChevronsUpDown } from 'lucide-react';
import EconomicSyncCard from '@/components/budget/EconomicSyncCard';
import logoImg from '@/assets/logo.png';

interface Props {
  txns: Transaction[];
  setTxns: React.Dispatch<React.SetStateAction<Transaction[]>>;
  customPL: PLRow[] | null;
  liquidityConfig: LiquidityConfig;
  setLiquidityConfig: (v: LiquidityConfig) => void;
}

type SortKey = 'dato' | 'belob' | 'konto' | 'type' | 'bilag';
type SortDir = 'asc' | 'desc';

export default function ImportTab({ txns, setTxns, customPL, liquidityConfig, setLiquidityConfig }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('dato');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [filterMoms, setFilterMoms] = useState('all');
  const [filterKonto, setFilterKonto] = useState<number | null>(null);
  const [filterKontoOpen, setFilterKontoOpen] = useState(false);
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [editingMoms, setEditingMoms] = useState<number | null>(null);
  const [confirmClearTxns, setConfirmClearTxns] = useState(false);

  const activePL = customPL ?? PL;
  const acctList = useMemo(() => activePL.filter(r => (r.t === 'acct' || r.t === 'bal') && r.nr), [activePL]);
  const acctMap = useMemo(() => new Map(acctList.map(r => [r.nr!, r.lbl || ''])), [acctList]);
  const [kontoPopoverOpen, setKontoPopoverOpen] = useState<number | null>(null);
  const filterAccounts = useMemo(() => Array.from(new Set(txns.map(t => t.konto))).sort((a, b) => a - b), [txns]);

  // Unique types for filter dropdown
  const uniqueTypes = useMemo(() => {
    const types = new Set(txns.map(t => t.type).filter(Boolean));
    return Array.from(types).sort();
  }, [txns]);

  // Filtered & sorted transactions
  const filteredTxns = useMemo(() => {
    let result = [...txns];
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      result = result.filter(t =>
        t.tekst.toLowerCase().includes(q) ||
        String(t.bilag).toLowerCase().includes(q) ||
        String(t.konto).includes(q) ||
        t.dato.includes(q) ||
        t.type.toLowerCase().includes(q) ||
        (t.faktura && t.faktura.toLowerCase().includes(q))
      );
    }
    if (filterType !== 'all') result = result.filter(t => t.type === filterType);
    if (filterKonto !== null) result = result.filter(t => t.konto === filterKonto);
    if (filterMoms !== 'all') result = result.filter(t => filterMoms === 'none' ? !t.moms : t.moms === filterMoms);
    if (filterDateFrom) result = result.filter(t => t.dato >= filterDateFrom);
    if (filterDateTo) result = result.filter(t => t.dato <= filterDateTo);
    result.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'dato': cmp = a.dato.localeCompare(b.dato); break;
        case 'belob': cmp = a.belob - b.belob; break;
        case 'konto': cmp = a.konto - b.konto; break;
        case 'type': cmp = a.type.localeCompare(b.type); break;
        case 'bilag': cmp = String(a.bilag).localeCompare(String(b.bilag)); break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return result;
  }, [txns, searchTerm, filterType, filterKonto, filterMoms, filterDateFrom, filterDateTo, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  };

  const SortIcon = ({ col }: { col: SortKey }) => {
    if (sortKey !== col) return <ArrowUpDown className="h-3 w-3 opacity-30" />;
    return sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />;
  };

  return (
    <div className="space-y-6">
      <EconomicSyncCard activePL={activePL} liquidityConfig={liquidityConfig} setLiquidityConfig={setLiquidityConfig} />

      <Card>
        <CardHeader className="pb-2 flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-semibold">Posteringer ({filteredTxns.length}{filteredTxns.length !== txns.length ? ` af ${txns.length}` : ''})</CardTitle>
          {txns.length > 0 && (
            <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => setConfirmClearTxns(true)}>
              <Trash2 className="h-3.5 w-3.5 mr-1" />Ryd alt
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {txns.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Ingen posteringer endnu. Tryk "Hent fra e-conomic nu" for at hente dem.</p>
          ) : (
            <div className="space-y-3">
              {/* Filters */}
              <div className="flex flex-wrap gap-2 items-center">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input placeholder="Søg i posteringer…" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="pl-9 h-9 text-sm" />
                </div>
                <Popover open={filterKontoOpen} onOpenChange={setFilterKontoOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" aria-label="Filtrer efter konto" aria-expanded={filterKontoOpen} className="w-[240px] max-w-full h-9 justify-between text-sm font-normal">
                      <span className="truncate">{filterKonto === null ? 'Alle konti' : `${filterKonto} ${acctMap.get(filterKonto) || 'Ukendt konto'}`}</span>
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[300px] max-w-[calc(100vw-2rem)] p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Søg kontonummer eller navn…" />
                      <CommandList>
                        <CommandEmpty>Ingen konto fundet</CommandEmpty>
                        <CommandGroup>
                          <CommandItem value="Alle konti" onSelect={() => { setFilterKonto(null); setFilterKontoOpen(false); }}>
                            <Check className={`mr-2 h-4 w-4 ${filterKonto === null ? 'opacity-100' : 'opacity-0'}`} />
                            Alle konti
                          </CommandItem>
                          {filterAccounts.map(konto => (
                            <CommandItem key={konto} value={`${konto} ${acctMap.get(konto) || 'Ukendt konto'}`} onSelect={() => { setFilterKonto(konto); setFilterKontoOpen(false); }}>
                              <Check className={`mr-2 h-4 w-4 ${filterKonto === konto ? 'opacity-100' : 'opacity-0'}`} />
                              <span className="font-mono mr-2">{konto}</span>
                              <span className="truncate">{acctMap.get(konto) || 'Ukendt konto'}</span>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                <Select value={filterType} onValueChange={setFilterType}>
                  <SelectTrigger className="w-[160px] h-9 text-sm"><SelectValue placeholder="Type" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Alle typer</SelectItem>
                    {uniqueTypes.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={filterMoms} onValueChange={setFilterMoms}>
                  <SelectTrigger className="w-[130px] h-9 text-sm"><SelectValue placeholder="Moms" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Alle moms</SelectItem>
                    <SelectItem value="I25">I25</SelectItem>
                    <SelectItem value="U25">U25</SelectItem>
                    <SelectItem value="none">Ingen moms</SelectItem>
                  </SelectContent>
                </Select>
                <Input type="date" value={filterDateFrom} onChange={e => setFilterDateFrom(e.target.value)} className="w-[150px] h-9 text-sm" placeholder="Fra dato" />
                <Input type="date" value={filterDateTo} onChange={e => setFilterDateTo(e.target.value)} className="w-[150px] h-9 text-sm" placeholder="Til dato" />
                {(filterDateFrom || filterDateTo) && (
                  <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => { setFilterDateFrom(''); setFilterDateTo(''); }}>Nulstil dato</Button>
                )}
              </div>

              <div className="overflow-auto max-h-[500px] rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-card z-10">
                    <tr className="border-b text-xs text-muted-foreground">
                      <th className="px-3 py-2 text-left cursor-pointer select-none hover:text-foreground" onClick={() => toggleSort('type')}>
                        <span className="inline-flex items-center gap-1">Type <SortIcon col="type" /></span>
                      </th>
                      <th className="px-3 py-2 text-left cursor-pointer select-none hover:text-foreground" onClick={() => toggleSort('dato')}>
                        <span className="inline-flex items-center gap-1">Dato <SortIcon col="dato" /></span>
                      </th>
                      <th className="px-3 py-2 text-left cursor-pointer select-none hover:text-foreground" onClick={() => toggleSort('bilag')}>
                        <span className="inline-flex items-center gap-1">Bilag <SortIcon col="bilag" /></span>
                      </th>
                      <th className="px-3 py-2 text-left">Faktura</th>
                      <th className="px-3 py-2 text-left">Tekst</th>
                      <th className="px-3 py-2 text-right cursor-pointer select-none hover:text-foreground" onClick={() => toggleSort('belob')}>
                        <span className="inline-flex items-center gap-1 justify-end">Beløb <SortIcon col="belob" /></span>
                      </th>
                      <th className="px-3 py-2 text-right cursor-pointer select-none hover:text-foreground" onClick={() => toggleSort('konto')}>
                        <span className="inline-flex items-center gap-1 justify-end">Konto <SortIcon col="konto" /></span>
                      </th>
                      <th className="px-3 py-2 text-center">Moms</th>
                      <th className="px-3 py-2 text-right">Modkonto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTxns.map(t => (
                      <tr key={t.id} className="border-b border-border/30 hover:bg-secondary/30">
                        <td className="px-3 py-1.5 text-xs text-muted-foreground">{t.type}</td>
                        <td className="px-3 py-1.5 text-xs tabular-nums">{t.dato}</td>
                        <td className="px-3 py-1.5 text-xs">{t.bilag}</td>
                        <td className="px-3 py-1.5 text-xs">{t.faktura || '–'}</td>
                        <td className="px-3 py-1.5 text-xs truncate max-w-[250px]">{t.tekst}</td>
                        <td className={`px-3 py-1.5 text-right text-xs tabular-nums ${t.belob < 0 ? 'text-[hsl(var(--budget-positive))]' : ''}`}>{fmtDec(t.belob)}</td>
                        <td className="px-3 py-1.5 text-right text-xs tabular-nums">
                          {kontoPopoverOpen === t.id ? (
                            <Popover open onOpenChange={(open) => { if (!open) setKontoPopoverOpen(null); }}>
                              <PopoverTrigger asChild>
                                <Button variant="outline" size="sm" className="h-6 w-auto min-w-[60px] text-xs px-2 font-mono">
                                  {t.konto} <ChevronsUpDown className="ml-1 h-3 w-3 opacity-50" />
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-[300px] p-0" align="end">
                                <Command>
                                  <CommandInput placeholder="Søg konto..." className="h-8 text-xs" />
                                  <CommandList>
                                    <CommandEmpty>Ingen konto fundet</CommandEmpty>
                                    <CommandGroup>
                                      {acctList.map(a => (
                                        <CommandItem
                                          key={a.nr}
                                          value={`${a.nr} ${a.lbl}`}
                                          onSelect={() => {
                                            setTxns(prev => prev.map(tx => tx.id === t.id ? { ...tx, konto: a.nr! } : tx));
                                            setKontoPopoverOpen(null);
                                          }}
                                          className="text-xs"
                                        >
                                          <Check className={`mr-2 h-3 w-3 ${t.konto === a.nr ? 'opacity-100' : 'opacity-0'}`} />
                                          <span className="font-mono mr-2">{a.nr}</span>
                                          <span className="truncate">{a.lbl}</span>
                                        </CommandItem>
                                      ))}
                                    </CommandGroup>
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                          ) : (
                            <span
                              className={`cursor-pointer hover:text-primary hover:underline ${!acctMap.has(t.konto) ? 'text-destructive' : ''}`}
                              onClick={() => setKontoPopoverOpen(t.id)}
                              title={acctMap.get(t.konto) || 'Ukendt konto — klik for at ændre'}
                            >
                              {t.konto}
                              {acctMap.has(t.konto) && (
                                <span className="ml-1 text-muted-foreground font-normal hidden lg:inline">{acctMap.get(t.konto)}</span>
                              )}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-center text-xs text-muted-foreground">
                          {editingMoms === t.id ? (
                            <select
                              value={t.moms || ''}
                              onChange={e => {
                                const val = e.target.value || null;
                                setTxns(prev => prev.map(tx => tx.id === t.id ? { ...tx, moms: val } : tx));
                                setEditingMoms(null);
                              }}
                              onBlur={() => setEditingMoms(null)}
                              className="border border-primary/30 rounded px-1 py-0.5 text-xs bg-secondary"
                              autoFocus
                            >
                              <option value="">Ingen</option>
                              <option value="I25">I25</option>
                              <option value="U25">U25</option>
                            </select>
                          ) : (
                            <span
                              className="cursor-pointer hover:text-primary hover:underline"
                              onClick={() => setEditingMoms(t.id)}
                              title="Klik for at ændre moms"
                            >
                              {t.moms || '–'}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-right text-xs tabular-nums text-muted-foreground">{t.modkonto || '–'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirmClearTxns} onOpenChange={setConfirmClearTxns}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <div className="flex items-center gap-2 mb-1">
              <img src={logoImg} alt="FraimeWorks" className="h-5 w-auto" />
              <span className="text-xs font-medium text-muted-foreground">FraimeWorks · Posteringer</span>
            </div>
            <AlertDialogTitle>Slet alle {txns.length} posteringer?</AlertDialogTitle>
            <AlertDialogDescription>
              Alle {txns.length} posteringer slettes permanent.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuller</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setTxns([]);
                setConfirmClearTxns(false);
              }}
            >
              Slet alle
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
