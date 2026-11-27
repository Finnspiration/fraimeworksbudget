import { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Trash2 } from 'lucide-react';
import { fmt } from '@/lib/budget-utils';
import { MONTHS, type PLRow, type Transaction } from '@/data/budget-constants';
import { get2026EconomicPostings, type SalaryRule } from '@/lib/budget-guide';

interface Props {
  year: number;
  salaries: SalaryRule[];
  plRows: PLRow[];
  allTxns: Transaction[];
  onAdd: () => void;
  onUpdate: (row: SalaryRule) => void;
  onDelete: (id: string) => void;
}

export default function BudgetGuideSalariesStep({ year, salaries, plRows, allTxns, onAdd, onUpdate, onDelete }: Props) {
  const salaryAccounts = useMemo(() => {
    const list = plRows.filter(r => r.t === 'acct' && r.nr != null && r.nr >= 2210 && r.nr <= 2299);
    if (!list.some(r => r.nr === 2210)) list.unshift({ t: 'acct', nr: 2210, lbl: 'Lønninger' });
    return list;
  }, [plRows]);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div>
          <CardTitle className="text-base">6. Løn ({year})</CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            Gælder for alle tre scenarier. Angiv månedsløn og periode pr. person.
          </p>
        </div>
        <Button size="sm" onClick={onAdd} className="gap-1.5">
          <Plus className="h-3.5 w-3.5" />Tilføj person
        </Button>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-y bg-muted/40 text-muted-foreground">
              <th className="text-left px-3 py-2 font-medium">Person</th>
              <th className="text-left px-3 py-2 font-medium">Lønkonto</th>
              <th className="text-right px-3 py-2 font-medium">2026 total</th>
              <th className="text-right px-3 py-2 font-medium">Månedsløn (kr.)</th>
              <th className="text-left px-3 py-2 font-medium">Fra md.</th>
              <th className="text-left px-3 py-2 font-medium">Til md.</th>
              <th className="text-right px-3 py-2 font-medium">{year} i alt</th>
              <th className="w-10 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {salaries.map(s => {
              const total2026 = get2026EconomicPostings(allTxns, s.konto).reduce((acc, t) => acc + Number(t.belob), 0);
              const monthCount = Math.max(0, s.to_month - s.from_month + 1);
              const annual = monthCount * Number(s.monthly_amount || 0);
              return (
                <tr key={s.id} className="border-b hover:bg-muted/20">
                  <td className="px-3 py-2">
                    <Input
                      className="h-7 w-36 text-xs"
                      value={s.person}
                      onChange={e => onUpdate({ ...s, person: e.target.value })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Select value={String(s.konto)} onValueChange={v => onUpdate({ ...s, konto: Number(v) })}>
                      <SelectTrigger className="h-7 w-48 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {salaryAccounts.map(a => (
                          <SelectItem key={a.nr} value={String(a.nr)} className="text-xs">
                            {a.nr} {a.lbl}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{fmt(total2026)}</td>
                  <td className="px-3 py-2 text-right">
                    <Input
                      type="number"
                      className="h-7 w-28 ml-auto text-right text-xs tabular-nums"
                      value={s.monthly_amount}
                      onChange={e => onUpdate({ ...s, monthly_amount: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Select value={String(s.from_month)} onValueChange={v => onUpdate({ ...s, from_month: Number(v) })}>
                      <SelectTrigger className="h-7 w-20 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MONTHS.map((m, idx) => (
                          <SelectItem key={idx + 1} value={String(idx + 1)} className="text-xs">{m}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-3 py-2">
                    <Select value={String(s.to_month)} onValueChange={v => onUpdate({ ...s, to_month: Number(v) })}>
                      <SelectTrigger className="h-7 w-20 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MONTHS.map((m, idx) => (
                          <SelectItem key={idx + 1} value={String(idx + 1)} className="text-xs">{m}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-medium">{fmt(annual)} kr.</td>
                  <td className="px-2 py-2 text-right">
                    {s.id && (
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => onDelete(s.id!)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}