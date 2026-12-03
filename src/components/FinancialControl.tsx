/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  Calendar,
  ArrowRight,
  Download,
  Printer,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { Transaction, Expense, ExpenseCategory, View } from '../types';

interface FinancialControlProps {
  transactions: Transaction[];
  expenses: Expense[];
  onNavigate: (view: View) => void;
  onMarkExpensePaid: (expense: Expense) => Promise<void> | void;
}

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  advocacia: 'Advocacia',
  escritorio: 'Escritório',
  particular: 'Particular',
  outros: 'Outros',
};

const getCurrentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const formatBRL = (val: number) =>
  val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const FinancialControl: React.FC<FinancialControlProps> = ({
  transactions,
  expenses,
  onNavigate,
  onMarkExpensePaid,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());

  const filteredTx = useMemo(() => {
    if (!selectedMonth) return transactions;
    return transactions.filter(tx => (tx.issueDate || tx.createdAt).slice(0, 7) === selectedMonth);
  }, [transactions, selectedMonth]);

  const filteredExpenses = useMemo(() => {
    if (!selectedMonth) return expenses;
    return expenses.filter(exp => exp.dueDate.slice(0, 7) === selectedMonth);
  }, [expenses, selectedMonth]);

  const summary = useMemo(() => {
    const factoringRevenue = filteredTx.reduce((sum, tx) => sum + Math.max(0, tx.grossValue - tx.netValue), 0);
    const recoveredFees = filteredTx
      .filter(tx => tx.status === 'liquidated' && tx.resolvedAmount && tx.resolvedAmount > tx.grossValue)
      .reduce((sum, tx) => sum + ((tx.resolvedAmount || 0) - tx.grossValue), 0);
    const totalRevenue = factoringRevenue + recoveredFees;

    const totalExpenses = filteredExpenses.reduce((sum, exp) => sum + exp.amount, 0);
    const paidExpenses = filteredExpenses.filter(e => e.status === 'paid').reduce((sum, e) => sum + e.amount, 0);
    const pendingExpenses = filteredExpenses.filter(e => e.status === 'pending').reduce((sum, e) => sum + e.amount, 0);

    const netBalance = totalRevenue - totalExpenses;
    const cashBalance = totalRevenue - paidExpenses;

    const byCategory = (['advocacia', 'escritorio', 'particular', 'outros'] as ExpenseCategory[]).map(cat => {
      const catItems = filteredExpenses.filter(e => e.category === cat);
      const total = catItems.reduce((s, e) => s + e.amount, 0);
      const paid = catItems.filter(e => e.status === 'paid').reduce((s, e) => s + e.amount, 0);
      const pending = catItems.filter(e => e.status === 'pending').reduce((s, e) => s + e.amount, 0);
      return {
        category: cat,
        label: CATEGORY_LABELS[cat],
        count: catItems.length,
        total,
        paid,
        pending,
        pct: totalExpenses > 0 ? (total / totalExpenses) * 100 : 0,
      };
    });

    return {
      totalRevenue,
      factoringRevenue,
      recoveredFees,
      totalExpenses,
      paidExpenses,
      pendingExpenses,
      netBalance,
      cashBalance,
      byCategory,
    };
  }, [filteredTx, filteredExpenses]);

  // Last 6 months comparative cash flow
  const monthlySeries = useMemo(() => {
    const months: { key: string; label: string; revenue: number; expense: number }[] = [];
    const base = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
      const revenue = transactions
        .filter(t => (t.issueDate || t.createdAt).slice(0, 7) === key)
        .reduce((s, t) => s + Math.max(0, t.grossValue - t.netValue), 0);
      const expense = expenses
        .filter(e => e.dueDate.slice(0, 7) === key)
        .reduce((s, e) => s + e.amount, 0);
      months.push({ key, label, revenue, expense });
    }
    return months;
  }, [transactions, expenses]);

  const maxMonthlyVal = Math.max(
    ...monthlySeries.flatMap(m => [m.revenue, m.expense]),
    1
  );

  const upcomingCommitments = useMemo(() => {
    return expenses
      .filter(e => e.status === 'pending')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 8);
  }, [expenses]);

  const handleExportCSV = () => {
    const rows = [
      ['Tipo', 'Nome / Descrição', 'Categoria', 'Data', 'Valor', 'Status'],
      ...filteredTx.map(tx => [
        'Receita (Deságio)',
        tx.issuer || tx.checkNumber,
        'Factoring',
        tx.issueDate || tx.createdAt.split('T')[0],
        Math.max(0, tx.grossValue - tx.netValue).toFixed(2),
        tx.status,
      ]),
      ...filteredExpenses.map(exp => [
        'Despesa',
        exp.name,
        CATEGORY_LABELS[exp.category],
        exp.dueDate,
        (-exp.amount).toFixed(2),
        exp.status,
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `controle_financeiro_${selectedMonth || 'geral'}.csv`;
    link.click();
  };

  const handlePrint = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor, permita pop-ups para imprimir.');
      return;
    }
    printWindow.document.write(`
      <html>
        <head>
          <title>S.E.G - Controle Financeiro</title>
          <style>
            body { font-family: sans-serif; padding: 24px; color: #0f172a; }
            .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 16px 0; }
            .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; }
            table { width: 100%; border-collapse: collapse; margin-top: 16px; }
            th, td { border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; text-align: left; }
            th { background: #f8fafc; font-size: 10px; text-transform: uppercase; }
          </style>
        </head>
        <body>
          <h1 style="margin:0;">S.E.G — Controle Financeiro</h1>
          <p style="font-size:12px; color:#64748b;">Competência: ${selectedMonth || 'Todo o período'} · Emitido em ${new Date().toLocaleString('pt-BR')}</p>
          <div class="grid">
            <div class="card"><small>Receitas (Taxas)</small><h3>R$ ${formatBRL(summary.totalRevenue)}</h3></div>
            <div class="card"><small>Total Despesas</small><h3>R$ ${formatBRL(summary.totalExpenses)}</h3></div>
            <div class="card"><small>Despesas Pagas</small><h3>R$ ${formatBRL(summary.paidExpenses)}</h3></div>
            <div class="card"><small>Resultado Líquido</small><h3>R$ ${formatBRL(summary.netBalance)}</h3></div>
          </div>
          <h3>Despesas por Centro de Custo</h3>
          <table>
            <thead><tr><th>Categoria</th><th>Qtd</th><th>Pago</th><th>Pendente</th><th>Total</th></tr></thead>
            <tbody>
              ${summary.byCategory.map(c => `
                <tr>
                  <td>${c.label}</td>
                  <td>${c.count}</td>
                  <td>R$ ${formatBRL(c.paid)}</td>
                  <td>R$ ${formatBRL(c.pending)}</td>
                  <td><strong>R$ ${formatBRL(c.total)}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <script>window.onload = () => { setTimeout(() => { window.print(); window.close(); }, 400); };</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Controle Financeiro</h1>
          <p className="text-slate-500 text-sm">Visão consolidada de receitas de factoring, despesas e fluxo de caixa.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-brand-primary"
          />
          {selectedMonth && (
            <button
              type="button"
              onClick={() => setSelectedMonth('')}
              className="px-3 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-200 transition-colors"
            >
              Ver Tudo
            </button>
          )}
          <button
            type="button"
            onClick={handlePrint}
            className="px-3 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50"
          >
            <Printer className="w-4 h-4" /> Imprimir
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Exportar CSV
          </button>
        </div>
      </header>

      {/* Top Financial Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Receitas (Taxas / Juros)</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-2 tabular-nums">
            R$ {formatBRL(summary.totalRevenue)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {filteredTx.length} operação(ões) no período
          </p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Total de Despesas</span>
            <TrendingDown className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold text-rose-600 mt-2 tabular-nums">
            R$ {formatBRL(summary.totalExpenses)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
            Pago: R$ {formatBRL(summary.paidExpenses)} · Pendente: R$ {formatBRL(summary.pendingExpenses)}
          </p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Resultado Líquido</span>
            <Wallet className="w-4 h-4 text-indigo-600" />
          </div>
          <p className={`text-2xl font-bold mt-2 tabular-nums ${summary.netBalance >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>
            R$ {formatBRL(summary.netBalance)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
            Caixa realizado (Receitas - Pagas): R$ {formatBRL(summary.cashBalance)}
          </p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Compromissos a Pagar</span>
            <Calendar className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-amber-700 mt-2 tabular-nums">
            R$ {formatBRL(summary.pendingExpenses)}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('expenses')}
            className="text-xs font-bold text-indigo-600 hover:underline mt-1 inline-flex items-center gap-1"
          >
            Gerenciar despesas <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Comparative Cash Flow + Cost Center Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold text-slate-800">Fluxo Mensal (Receitas vs. Despesas)</h2>
              <p className="text-xs text-slate-500">Comparativo dos últimos 6 meses.</p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Receitas</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> Despesas</span>
            </div>
          </div>

          <div className="space-y-4">
            {monthlySeries.map(m => (
              <div key={m.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700 uppercase">{m.label}</span>
                  <span className="text-slate-500 tabular-nums">
                    + R$ {formatBRL(m.revenue)} / - R$ {formatBRL(m.expense)}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${Math.max((m.revenue / maxMonthlyVal) * 100, m.revenue > 0 ? 3 : 0)}%` }}
                      className="h-full bg-emerald-500 rounded-full transition-all"
                    />
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${Math.max((m.expense / maxMonthlyVal) * 100, m.expense > 0 ? 3 : 0)}%` }}
                      className="h-full bg-rose-500 rounded-full transition-all"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold text-slate-800">Despesas por Centro de Custo</h2>
              <p className="text-xs text-slate-500">Distribuição entre Advocacia, Escritório e Particular.</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('report-expenses')}
              className="text-xs font-bold text-indigo-600 hover:underline"
            >
              Ver Relatório
            </button>
          </div>

          <div className="space-y-4">
            {summary.byCategory.map(cat => (
              <div key={cat.category} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">
                    {cat.label} <span className="text-slate-400 font-normal">({cat.count} lanç.)</span>
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    R$ {formatBRL(cat.total)} <span className="text-slate-400 font-normal">({cat.pct.toFixed(0)}%)</span>
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    style={{ width: `${Math.max(cat.pct, cat.total > 0 ? 3 : 0)}%` }}
                    className={`h-full rounded-full ${
                      cat.category === 'advocacia' ? 'bg-indigo-600' :
                      cat.category === 'escritorio' ? 'bg-blue-500' :
                      cat.category === 'particular' ? 'bg-amber-500' :
                      'bg-slate-500'
                    }`}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>Pago: R$ {formatBRL(cat.paid)}</span>
                  <span>Pendente: R$ {formatBRL(cat.pending)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Upcoming Commitments */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-slate-800">Próximos Compromissos a Pagar</h2>
            <p className="text-xs text-slate-500">Contas ordenadas por data de vencimento.</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('expenses')}
            className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1"
          >
            Abrir Despesas <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {upcomingCommitments.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Nenhum compromisso pendente no momento.
            </div>
          ) : (
            upcomingCommitments.map(exp => {
              const today = new Date().toISOString().split('T')[0];
              const isOverdueOrToday = exp.dueDate <= today;
              return (
                <div key={exp.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {isOverdueOrToday && <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
                      <span className="text-sm font-bold text-slate-800">{exp.name}</span>
                      <span className="text-xs text-slate-400">· {CATEGORY_LABELS[exp.category]}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      Vencimento: <strong className={isOverdueOrToday ? 'text-rose-600' : 'text-slate-700'}>
                        {new Date(exp.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')}
                      </strong>
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-sm font-bold text-slate-900 tabular-nums">
                      R$ {formatBRL(exp.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onMarkExpensePaid(exp)}
                      className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700 flex items-center gap-1 transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Pagar
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
