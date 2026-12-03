/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { 
  BarChart3, 
  Calendar, 
  Search, 
  Printer, 
  Download, 
  Building2, 
  TrendingUp, 
  FileText,
  DollarSign,
  TrendingDown
} from 'lucide-react';
import { Client, Bank, Transaction, View, OperationType, Expense, ExpenseCategory } from '../types';
import { calculateDaysDiff } from '../lib/calculations';

interface ReportGeneratorProps {
  view: View;
  transactions: Transaction[];
  clients: Client[];
  banks: Bank[];
  expenses?: Expense[];
}

export const ReportGenerator: React.FC<ReportGeneratorProps> = ({ view, transactions, clients, banks, expenses = [] }) => {
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedReportType, setSelectedReportType] = useState<OperationType | ''>('');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [expenseStatusFilter, setExpenseStatusFilter] = useState<'all' | 'pending' | 'paid'>('all');
  const [searchCode, setSearchCode] = useState('');
  const [codeScope, setCodeScope] = useState<'client' | 'document'>('client');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [specificDate, setSpecificDate] = useState(new Date().toISOString().split('T')[0]);

  const filteredTransactions = useMemo(() => {
    switch (view) {
      case 'report-client':
        return transactions.filter(tx => tx.clientId === selectedClientId);
      case 'report-type':
        return transactions.filter(tx => (tx.operationType || 'cheque') === selectedReportType);
      case 'report-code': {
        const term = searchCode.trim().toLowerCase();
        if (!term) return [];
        if (codeScope === 'client') {
          const matchingClientIds = new Set(
            clients
              .filter(c => (c.code || '').toLowerCase().includes(term))
              .map(c => c.id)
          );
          return transactions.filter(tx => matchingClientIds.has(tx.clientId));
        }
        return transactions.filter(tx =>
          (tx.checkNumber || '').toLowerCase().includes(term) ||
          tx.id.toLowerCase().includes(term)
        );
      }
      case 'report-period':
        if (!startDate || !endDate) return [];
        return transactions.filter(tx => {
          const date = tx.createdAt.split('T')[0];
          return date >= startDate && date <= endDate;
        });
      case 'report-date':
        return transactions.filter(tx => tx.createdAt.split('T')[0] === specificDate);
      case 'report-returned':
        return transactions.filter(tx => tx.status === 'returned');
      case 'report-open':
        return transactions.filter(tx => tx.status === 'active');
      default:
        return [];
    }
  }, [view, transactions, clients, selectedClientId, selectedReportType, searchCode, codeScope, startDate, endDate, specificDate]);

  const totals = useMemo(() => {
    const agg = filteredTransactions.reduce((acc, tx) => {
      let days = 0;
      if (tx.issueDate && tx.dueDate) {
        days = calculateDaysDiff(new Date(tx.issueDate + 'T12:00:00'), new Date(tx.dueDate + 'T12:00:00'), true);
      } else if (tx.createdAt && tx.dueDate) {
        days = calculateDaysDiff(
          new Date(tx.createdAt),
          new Date(tx.dueDate + (tx.dueDate.includes('T') ? '' : 'T12:00:00')),
          true
        );
      }
      return {
        gross: acc.gross + tx.grossValue,
        net: acc.net + tx.netValue,
        tax: acc.tax + (tx.grossValue - tx.netValue),
        daysSum: acc.daysSum + days,
        count: acc.count + 1
      };
    }, { gross: 0, net: 0, tax: 0, daysSum: 0, count: 0 });
    const avgDays = agg.count > 0 ? agg.daysSum / agg.count : 0;
    return { ...agg, avgDays };
  }, [filteredTransactions]);

  const filteredExpenses = useMemo(() => {
    if (view !== 'report-expenses') return [];
    return expenses.filter(exp => {
      if (expenseCategoryFilter !== 'all' && exp.category !== expenseCategoryFilter) return false;
      if (expenseStatusFilter !== 'all' && exp.status !== expenseStatusFilter) return false;
      if (startDate && exp.dueDate < startDate) return false;
      if (endDate && exp.dueDate > endDate) return false;
      return true;
    });
  }, [view, expenses, expenseCategoryFilter, expenseStatusFilter, startDate, endDate]);

  const expenseTotals = useMemo(() => {
    const byCat = { advocacia: 0, escritorio: 0, particular: 0, outros: 0 };
    let total = 0;
    let paid = 0;
    let pending = 0;
    for (const exp of filteredExpenses) {
      total += exp.amount;
      byCat[exp.category] = (byCat[exp.category] || 0) + exp.amount;
      if (exp.status === 'paid') paid += exp.amount;
      else pending += exp.amount;
    }
    return { total, paid, pending, byCat, count: filteredExpenses.length };
  }, [filteredExpenses]);

  const handleExport = () => {
    if (view === 'report-expenses') {
      const catNames: Record<ExpenseCategory, string> = {
        advocacia: 'Advocacia',
        escritorio: 'Escritório',
        particular: 'Particular',
        outros: 'Outros',
      };
      const headers = ['Nome', 'Categoria', 'Vencimento', 'Valor', 'Status', 'Recorrente', 'Descrição'];
      const rows = filteredExpenses.map(exp => [
        `"${exp.name.replace(/"/g, '""')}"`,
        catNames[exp.category],
        exp.dueDate,
        exp.amount.toFixed(2),
        exp.status === 'paid' ? 'Pago' : 'Pendente',
        exp.isRecurring ? 'Sim' : 'Não',
        `"${(exp.description || '').replace(/"/g, '""')}"`,
      ]);
      const csvContent = [headers, ...rows].map(e => e.join(',')).join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'relatorio_despesas.csv';
      link.click();
      return;
    }

    const headers = ['ID', 'Data', 'Cliente', 'Emitente', 'Banco', 'Cheque', 'Vencimento', 'Status', 'Bruto', 'Líquido'];
    const rows = filteredTransactions.map(tx => [
      tx.id,
      new Date(tx.createdAt).toLocaleDateString('pt-BR'),
      clients.find(c => c.id === tx.clientId)?.name || 'N/A',
      tx.issuer,
      banks.find(b => b.id === tx.bankId)?.name || 'N/A',
      tx.checkNumber,
      tx.dueDate,
      tx.status,
      tx.grossValue.toFixed(2),
      tx.netValue.toFixed(2)
    ]);
    
    const csvContent = [headers, ...rows].map(e => e.join(",")).join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `relatorio_factory_${view}.csv`;
    link.click();
  };

  const renderFilter = () => {
    switch (view) {
      case 'report-client':
        return (
          <div className="flex flex-col gap-2">
            <label className="text-xs font-bold text-slate-500 uppercase">Selecionar Cliente</label>
            <select 
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full md:w-80 px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary"
            >
              <option value="">Selecione um cliente...</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name || '(Sem nome)'} {c.code ? `[CÓD: ${c.code}]` : ''}</option>)}
            </select>
          </div>
        );
      case 'report-type':
        return (
          <div className="flex flex-col gap-2">
            <label className="text-xs font-bold text-slate-500 uppercase">Selecionar Tipo</label>
            <select 
              value={selectedReportType}
              onChange={(e) => setSelectedReportType(e.target.value as OperationType)}
              className="w-full md:w-80 px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary font-bold"
            >
              <option value="">Selecione um tipo...</option>
              <option value="cheque">CHEQUES</option>
              <option value="promissoria">PROMISSÓRIAS</option>
              <option value="nota_fiscal">NOTAS FISCAIS</option>
            </select>
          </div>
        );
      case 'report-code': {
        const codedClients = clients.filter(c => !!c.code);
        return (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-4 items-end">
              <div className="flex flex-col gap-2 flex-1 min-w-[240px] max-w-md">
                <label className="text-xs font-bold text-slate-500 uppercase">Pesquisar por Código</label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchCode}
                    onChange={(e) => setSearchCode(e.target.value)}
                    placeholder={codeScope === 'client' ? 'Digite o código do cliente (ex: 12345)...' : 'Digite o nº do cheque, documento ou ID...'}
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary font-mono font-semibold"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-500 uppercase">Tipo de Código</label>
                <select
                  value={codeScope}
                  onChange={(e) => setCodeScope(e.target.value as 'client' | 'document')}
                  className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary font-semibold text-slate-700"
                >
                  <option value="client">Código do Cliente</option>
                  <option value="document">Nº Documento / Cheque</option>
                </select>
              </div>

              {codeScope === 'client' && codedClients.length > 0 && (
                <div className="flex flex-col gap-2 min-w-[220px]">
                  <label className="text-xs font-bold text-slate-500 uppercase">Atalho por Cliente</label>
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setSearchCode(e.target.value);
                    }}
                    className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary"
                  >
                    <option value="">Selecionar código cadastrado...</option>
                    {codedClients.map(c => (
                      <option key={c.id} value={c.code}>
                        [{c.code}] {c.name || '(Sem nome)'}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        );
      }
      case 'report-period':
        return (
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-slate-500 uppercase">Data Inicial</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary" />
            </div>
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-slate-500 uppercase">Data Final</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary" />
            </div>
          </div>
        );
      case 'report-date':
        return (
          <div className="flex flex-col gap-2">
            <label className="text-xs font-bold text-slate-500 uppercase">Selecionar Data</label>
            <input type="date" value={specificDate} onChange={(e) => setSpecificDate(e.target.value)} className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary" />
          </div>
        );
      case 'report-returned':
        return (
          <div className="p-2 py-4 text-slate-600 italic text-sm">
            Listando todos os títulos com status <span className="font-bold text-rose-600 underline">DEVOLVIDO</span> que aguardam liquidação.
          </div>
        );
      case 'report-open':
        return (
          <div className="p-2 py-4 text-slate-600 italic text-sm">
            Listando todos os títulos com status <span className="font-bold text-indigo-600 underline">ATIVO</span> (em aberto na carteira).
          </div>
        );
      case 'report-expenses':
        return (
          <div className="flex flex-wrap gap-4 items-end">
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-slate-500 uppercase">Centro de Custo</label>
              <select
                value={expenseCategoryFilter}
                onChange={e => setExpenseCategoryFilter(e.target.value as 'all' | ExpenseCategory)}
                className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary font-semibold"
              >
                <option value="all">TOTAL (Todas as Categorias)</option>
                <option value="advocacia">Advocacia</option>
                <option value="escritorio">Escritório</option>
                <option value="particular">Particular</option>
                <option value="outros">Outros</option>
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-slate-500 uppercase">Status</label>
              <select
                value={expenseStatusFilter}
                onChange={e => setExpenseStatusFilter(e.target.value as 'all' | 'pending' | 'paid')}
                className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary font-semibold"
              >
                <option value="all">Todos</option>
                <option value="pending">Pendentes</option>
                <option value="paid">Pagos</option>
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-slate-500 uppercase">Vencimento Inicial</label>
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary"
              />
            </div>
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-slate-500 uppercase">Vencimento Final</label>
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary"
              />
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  const handlePrint = () => {
    const printContent = document.getElementById('report-content-to-print');
    if (!printContent) return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor, permita pop-ups para imprimir.');
      return;
    }

    const html = `
      <html>
        <head>
          <title>S.E.G - Relatório</title>
          <script src="https://cdn.tailwindcss.com"></script>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
            body { 
              font-family: 'Inter', sans-serif; 
              background: white !important;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            @page {
              size: A4;
              margin: 8mm;
            }
            @media print {
              .no-print { display: none; }
              body { margin: 0; padding: 0; }
              header { margin-bottom: 10px !important; padding-bottom: 5px !important; border-bottom: 1px solid #e2e8f0 !important; }
              h1 { font-size: 16px !important; margin: 0 !important; }
              .header-info { display: flex !important; justify-content: space-between !important; align-items: baseline !important; }
              .header-info p { font-size: 9px !important; margin: 0 !important; }
              
              /* Force table to fit and avoid overlap */
              table { width: 100% !important; border-collapse: collapse !important; }
              th, td { 
                font-size: 7.5px !important; 
                padding: 4px 2px !important; 
                word-wrap: break-word !important; 
                line-height: 1.2 !important;
                vertical-align: top !important;
              }
              .overflow-x-auto { overflow: visible !important; }

              /* Define column widths for consistency */
              th:nth-child(1), td:nth-child(1) { width: 12% !important; } /* Data */
              th:nth-child(2), td:nth-child(2) { width: 35% !important; } /* Operação */
              th:nth-child(3), td:nth-child(3) { width: 23% !important; } /* Banco */
              th:nth-child(4), td:nth-child(4) { width: 10% !important; } /* Bruto */
              th:nth-child(5), td:nth-child(5) { width: 10% !important; } /* Líquido */
              th:nth-child(6), td:nth-child(6) { width: 10% !important; } /* Status */
              
              /* Compact summary cards for print */
              .summary-grid { 
                display: grid !important; 
                grid-template-columns: 1fr 1fr !important;
                gap: 8px !important; 
                margin-bottom: 10px !important;
              }
              .summary-group {
                display: grid !important;
                grid-template-columns: 1fr 1fr !important;
                gap: 5px !important;
              }
              .summary-card { 
                padding: 6px !important; 
                border: 1px solid #e2e8f0 !important;
                background-color: #f8fafc !important;
              }
              .summary-card span { font-size: 7px !important; line-height: 1 !important; color: #64748b !important; }
              .summary-card p { font-size: 11px !important; margin-top: 2px !important; font-weight: 800 !important; }
              
              /* Hide icons and unnecessary elements in print */
              svg, .rounded-lg, .print\:hidden { display: none !important; }
            }
          </style>
        </head>
        <body>
          <div class="p-2">
            <header class="header-info pb-2 mb-2 border-b">
              <h1 class="font-bold">S.E.G - GESTÃO FINANCEIRA</h1>
              <p class="text-slate-500 uppercase tracking-tighter font-semibold">Relatório • Gerado em ${new Date().toLocaleString('pt-BR')}</p>
            </header>
            ${printContent.innerHTML}
          </div>
          <script>
            window.onload = () => {
              setTimeout(() => {
                window.print();
                window.close();
              }, 800);
            };
          </script>
        </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
  };

  return (
    <div className="space-y-4 md:space-y-8" id="report-content-to-print">
      <header className="flex items-center justify-between print:mb-2">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-800 print:text-base">
            {view === 'report-client' ? 'Pesquisa por Cliente' : 
             view === 'report-type' ? 'Pesquisa por Tipo' :
             view === 'report-code' ? 'Pesquisa por Código' :
             view === 'report-period' ? 'Relatório por Período' : 
             view === 'report-date' ? 'Relatório por Data' :
             view === 'report-returned' ? 'Relatório de Cheques Devolvidos' :
             view === 'report-expenses' ? 'Relatório de Despesas' :
             'Relatório de Títulos em Aberto'}
          </h1>
          <p className="text-slate-500 text-xs md:text-sm print:hidden">
            {view === 'report-expenses'
              ? 'Analise os gastos totais e separados por Advocacia, Escritório e Particular.'
              : 'Gere análises detalhadas das movimentações financeiras.'}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <button 
            onClick={handlePrint} 
            className="p-2 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <Printer className="w-5 h-5 text-slate-600" />
          </button>
          <button 
            onClick={handleExport}
            className="bg-white border border-slate-200 text-slate-700 px-4 py-2 rounded-lg font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors shadow-sm"
          >
            <Download className="w-5 h-5" />
            Exportar CSV
          </button>
        </div>
      </header>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100 print:hidden">
        {renderFilter()}
      </div>

      {view === 'report-expenses' ? (
        filteredExpenses.length > 0 ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm summary-card">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Total Geral</span>
                <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                  R$ {expenseTotals.total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </p>
                <span className="text-xs text-slate-500">{expenseTotals.count} lançamento(s)</span>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm summary-card">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Advocacia</span>
                <p className="text-xl font-bold text-indigo-700 mt-1 tabular-nums">
                  R$ {expenseTotals.byCat.advocacia.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </p>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm summary-card">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Escritório</span>
                <p className="text-xl font-bold text-amber-700 mt-1 tabular-nums">
                  R$ {expenseTotals.byCat.escritorio.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </p>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm summary-card">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Particular</span>
                <p className="text-xl font-bold text-rose-700 mt-1 tabular-nums">
                  R$ {expenseTotals.byCat.particular.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </p>
                {expenseTotals.byCat.outros > 0 && (
                  <span className="text-xs text-slate-500">
                    Outros: R$ {expenseTotals.byCat.outros.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </span>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-slate-500 font-medium border-b border-slate-100 text-[10px] uppercase tracking-wider">
                    <tr>
                      <th className="px-6 py-4">Vencimento</th>
                      <th className="px-6 py-4">Despesa / Compromisso</th>
                      <th className="px-6 py-4">Categoria</th>
                      <th className="px-6 py-4 text-right">Valor (R$)</th>
                      <th className="px-6 py-4 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[13px]">
                    {filteredExpenses.map((exp, idx) => (
                      <tr key={exp.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-zebra-table'}>
                        <td className="px-6 py-3.5 text-slate-600 tabular-nums">
                          {exp.dueDate ? new Date(exp.dueDate + 'T12:00:00').toLocaleDateString('pt-BR') : '-'}
                        </td>
                        <td className="px-6 py-3.5">
                          <div className="font-bold text-slate-800">{exp.name}</div>
                          {exp.description && <div className="text-xs text-slate-500">{exp.description}</div>}
                        </td>
                        <td className="px-6 py-3.5 font-semibold text-slate-700 capitalize">
                          {exp.category === 'escritorio' ? 'Escritório' : exp.category}
                        </td>
                        <td className="px-6 py-3.5 text-right font-bold text-slate-900 tabular-nums">
                          R$ {exp.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-6 py-3.5 text-center">
                          <span className={`text-xs font-bold ${exp.status === 'paid' ? 'text-emerald-600' : 'text-amber-600'}`}>
                            {exp.status === 'paid' ? 'PAGO' : 'PENDENTE'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-dashed border-slate-200 py-24 text-center">
            <BarChart3 className="w-16 h-16 text-slate-200 mx-auto mb-4" />
            <h3 className="text-lg font-bold text-slate-800">Nenhuma despesa encontrada</h3>
            <p className="text-slate-500 text-sm">Ajuste os filtros acima ou cadastre novas despesas no módulo Despesas.</p>
          </div>
        )
      ) : (
      <>
      {filteredTransactions.length > 0 && (
        <>
          {/* Summary Cards - Grouped in Pairs */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:gap-2 summary-grid">
            {/* Group 1: Bruto and Líquido */}
            <div className="grid grid-cols-2 gap-2 md:gap-4 summary-group">
              <div className="bg-white p-4 md:p-5 rounded-xl border border-slate-100 shadow-sm print:rounded-none summary-card">
                <div className="flex items-center gap-2 md:gap-3 mb-2 md:mb-3">
                  <div className="p-2 rounded-lg bg-blue-50 print:hidden">
                    <DollarSign className="w-4 h-4 text-blue-600" />
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Bruto Total</span>
                </div>
                <p className="text-base md:text-xl font-bold text-slate-800">
                  R$ {totals.gross.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </p>
              </div>

              <div className="bg-white p-4 md:p-5 rounded-xl border border-slate-100 shadow-sm print:rounded-none summary-card">
                <div className="flex items-center gap-2 md:gap-3 mb-2 md:mb-3">
                  <div className="p-2 rounded-lg bg-emerald-50 print:hidden">
                    <TrendingUp className="w-4 h-4 text-emerald-600" />
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Líquido Pago</span>
                </div>
                <p className="text-base md:text-xl font-bold text-emerald-600">
                  R$ {totals.net.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </p>
              </div>
            </div>

            {/* Group 2: Receita and Operações */}
            <div className="grid grid-cols-2 gap-2 md:gap-4 summary-group">
              <div className="bg-white p-4 md:p-5 rounded-xl border border-slate-100 shadow-sm print:rounded-none summary-card">
                <div className="flex items-center gap-2 md:gap-3 mb-2 md:mb-3">
                  <div className="p-2 rounded-lg bg-amber-50 print:hidden">
                    <TrendingDown className="w-4 h-4 text-amber-600" />
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Receita</span>
                </div>
                <p className="text-base md:text-xl font-bold text-amber-600">
                  R$ {totals.tax.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </p>
              </div>

              <div className="bg-white p-4 md:p-5 rounded-xl border border-slate-100 shadow-sm print:rounded-none summary-card">
                <div className="flex items-center gap-2 md:gap-3 mb-2 md:mb-3">
                  <div className="p-2 rounded-lg bg-slate-50 print:hidden">
                    <FileText className="w-4 h-4 text-slate-600" />
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Operações</span>
                </div>
                <p className="text-base md:text-xl font-bold text-slate-800">
                  {totals.count}
                </p>
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-500 font-medium border-b border-slate-100 text-[10px] uppercase tracking-wider">
                  <tr>
                    <th className="px-6 py-4">Data</th>
                    <th className="px-6 py-4">Operação (Cliente / Emitente)</th>
                    <th className="px-6 py-4">Banco / Cheque</th>
                    <th className="px-6 py-4 text-right">Bruto (R$)</th>
                    <th className="px-6 py-4 text-right">Líquido (R$)</th>
                    <th className="px-6 py-4 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px]">
                  {filteredTransactions.map((tx, index) => (
                    <tr 
                      key={tx.id} 
                      className={`transition-colors border-b border-slate-50 print:border-slate-200 ${
                        index % 2 === 0 ? 'bg-white' : 'bg-zebra-table'
                      }`}
                    >
                      <td className="px-6 py-4 text-slate-500">
                        {new Date(tx.createdAt).toLocaleDateString('pt-BR')}
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-bold text-slate-800 text-[11px] uppercase truncate max-w-[200px] print:max-w-none print:whitespace-normal">
                          {clients.find(c => c.id === tx.clientId)?.name}
                        </div>
                        {tx.issuer && (
                          <div className="text-[10px] text-slate-600 mt-0.5 font-bold uppercase overflow-visible print:text-[8px]">
                            <span className="text-slate-400 font-extrabold text-[8px] mr-1 print:text-[7px]">EMIT:</span>
                            {tx.issuer}
                          </div>
                        )}
                        <div className="flex items-center gap-2 mt-1">
                          <span className={`px-1.5 py-0.5 rounded text-[7px] font-black uppercase ring-1 ring-inset ${
                            tx.operationType === 'promissoria' ? 'bg-amber-50 text-amber-600 ring-amber-500/20' :
                            tx.operationType === 'nota_fiscal' ? 'bg-blue-50 text-blue-600 ring-blue-500/20' :
                            'bg-indigo-50 text-indigo-600 ring-indigo-500/20'
                          }`}>
                            {tx.operationType === 'promissoria' ? 'PROMISSÓRIA' :
                             tx.operationType === 'nota_fiscal' ? 'NOTA FISCAL' :
                             'CHEQUE'}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        {tx.bankId ? (
                          <div className="text-[10px] text-slate-500 flex items-center gap-1 uppercase font-bold print:text-[8px] print:leading-tight">
                            <Building2 className="w-3 h-3 print:hidden" /> {banks.find(b => b.id === tx.bankId)?.name || 'Banco Excluído'}
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-400 font-bold print:text-[8px]">-</div>
                        )}
                        <div className="font-mono text-xs text-slate-600 mt-1 print:text-[9px]">{tx.checkNumber}</div>
                      </td>
                      <td className="px-6 py-4 text-right font-medium">
                        {tx.grossValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-6 py-4 text-right font-bold text-emerald-600">
                        {tx.netValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                          tx.status === 'active' ? 'bg-indigo-100 text-indigo-700' :
                          tx.status === 'liquidated' ? 'bg-emerald-100 text-emerald-700' :
                          'bg-rose-100 text-rose-700'
                        }`}>
                          {tx.status === 'active' ? 'ATIVO' :
                           tx.status === 'liquidated' ? 'LIQUIDADO' :
                           'DEVOLVIDO'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-bold text-xs">
                    <td colSpan={3} className="px-6 py-3 text-right uppercase text-slate-600">
                      Soma de Todos os Cheques ({totals.count} • Média: {Number.isInteger(totals.avgDays) ? totals.avgDays : totals.avgDays.toFixed(1).replace('.', ',')} dias):
                    </td>
                    <td className="px-6 py-3 text-right text-slate-900">
                      R$ {totals.gross.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-6 py-3 text-right text-emerald-700">
                      R$ {totals.net.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-6 py-3 text-center text-rose-600 text-[10px]">
                      Desc: - R$ {totals.tax.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="hidden print:block mt-4 pt-3 border-t-2 border-slate-300" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
            <div className="grid grid-cols-5 gap-2 mb-8">
              <div className="border border-slate-300 p-2 bg-slate-50">
                <div className="text-[7px] font-bold uppercase text-slate-500">Soma dos Cheques</div>
                <div className="text-[11px] font-bold text-slate-800">{totals.count} {totals.count === 1 ? 'cheque' : 'cheques'}</div>
              </div>
              <div className="border border-slate-300 p-2 bg-slate-50">
                <div className="text-[7px] font-bold uppercase text-slate-500">Média de Dias</div>
                <div className="text-[11px] font-bold text-indigo-700">
                  {Number.isInteger(totals.avgDays) ? totals.avgDays : totals.avgDays.toFixed(1).replace('.', ',')} dias
                </div>
              </div>
              <div className="border border-slate-300 p-2 bg-white">
                <div className="text-[7px] font-bold uppercase text-slate-500">Valor Bruto</div>
                <div className="text-[11px] font-bold text-slate-800">R$ {totals.gross.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>
              </div>
              <div className="border-2 border-rose-500 p-2 bg-rose-50">
                <div className="text-[7px] font-bold uppercase text-rose-700">Valor Descontado</div>
                <div className="text-[11px] font-bold text-rose-700">- R$ {totals.tax.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>
              </div>
              <div className="border-2 border-emerald-600 p-2 bg-emerald-50">
                <div className="text-[7px] font-bold uppercase text-emerald-800">Valor Líquido Final</div>
                <div className="text-[11px] font-bold text-emerald-700">R$ {totals.net.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-12 mt-10">
              <div className="border-t border-slate-600 pt-1.5 text-center">
                <div className="text-[9px] font-bold uppercase text-slate-800">
                  {view === 'report-client' && selectedClientId
                    ? (clients.find(c => c.id === selectedClientId)?.name || 'Cliente / Tomador')
                    : 'Cliente / Tomador'}
                </div>
                <div className="text-[7px] uppercase text-slate-500">Assinatura de Quem Desconta</div>
              </div>
              <div className="border-t border-slate-600 pt-1.5 text-center">
                <div className="text-[9px] font-bold uppercase text-slate-800">S.E.G</div>
                <div className="text-[7px] uppercase text-slate-500">S.E.G — Assinatura Autorizada</div>
              </div>
            </div>
          </div>
        </>
      )}

      {filteredTransactions.length === 0 && (
        <div className="bg-white rounded-2xl border border-dashed border-slate-200 py-24 text-center">
          <BarChart3 className="w-16 h-16 text-slate-200 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-slate-800">Nenhum dado encontrado</h3>
          <p className="text-slate-500 text-sm">Selecione os filtros acima para gerar o relatório.</p>
        </div>
      )}
      </>
      )}
    </div>
  );
};
