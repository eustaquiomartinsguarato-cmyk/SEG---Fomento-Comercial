/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Client, Bank, Transaction, SystemSettings } from '../types';
import { User } from 'lucide-react';
import { calculateDaysDiff } from '../lib/calculations';

interface ReceiptProps {
  transactions: Transaction[];
  client: Client;
  banks: Bank[];
  settings: SystemSettings;
}

const formatBRL = (value: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const Receipt: React.FC<ReceiptProps> = ({ transactions, client, banks, settings }) => {
  const totalGross = transactions.reduce((sum, tx) => sum + tx.grossValue, 0);
  const totalNet = transactions.reduce((sum, tx) => sum + tx.netValue, 0);
  const totalDiscounted = Math.max(0, totalGross - totalNet);
  const discountPct = totalGross > 0 ? (totalDiscounted / totalGross) * 100 : 0;

  const getTxDays = (tx: Transaction) => {
    if (!tx.dueDate) return 0;
    const due = new Date(tx.dueDate.includes('T') ? tx.dueDate : tx.dueDate + 'T12:00:00');
    const start = tx.issueDate
      ? new Date(tx.issueDate.includes('T') ? tx.issueDate : tx.issueDate + 'T12:00:00')
      : new Date(tx.createdAt);
    return calculateDaysDiff(start, due, true);
  };

  const totalDays = transactions.reduce((sum, tx) => sum + getTxDays(tx), 0);
  const avgDays = transactions.length > 0 ? totalDays / transactions.length : 0;
  const formattedAvgDays = Number.isInteger(avgDays)
    ? `${avgDays}`
    : avgDays.toFixed(1).replace('.', ',');

  const ReceiptContent = ({ copyLabel }: { copyLabel: string }) => (
    <div className="border border-slate-200 p-4 md:p-6 mb-4 md:mb-6 bg-white print:border-slate-800 print:p-4 print:mb-4">
      <div className="flex justify-between items-start border-b border-slate-200 pb-3 mb-4 print:border-slate-800 print:pb-2 print:mb-3">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-800 uppercase tracking-tighter print:text-lg">
            {settings.companyName}
          </h1>
          <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-0.5 print:text-[8px]">
            Comprovante de Operação de Factoring
          </p>
        </div>
        <div className="text-right">
          <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">{copyLabel}</p>
          <p className="text-xs font-bold text-slate-700 print:text-[10px]">
            {transactions[0]?.createdAt
              ? new Date(transactions[0].createdAt).toLocaleString('pt-BR')
              : new Date().toLocaleString('pt-BR')}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap justify-between items-start gap-4 mb-4 print:mb-3 bg-slate-50 border border-slate-200 rounded-xl p-3 print:bg-slate-50 print:border-slate-400">
        <div>
          <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
            <User className="w-3 h-3" /> Tomador / Cliente
          </p>
          <p className="text-base font-bold text-slate-800 print:text-sm">
            {client?.name || 'Sem nome'}
            {client?.code ? <span className="ml-2 text-xs font-mono text-slate-500">[CÓD: {client.code}]</span> : null}
          </p>
          {client?.document && <p className="text-xs text-slate-600 print:text-[10px]">{client.document}</p>}
        </div>
        <div className="text-right flex gap-6">
          <div>
            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Qtd. de Cheques</p>
            <p className="text-base font-black text-slate-800 print:text-sm">
              {transactions.length} {transactions.length === 1 ? 'título' : 'títulos'}
            </p>
          </div>
          <div>
            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Média de Dias</p>
            <p className="text-base font-black text-indigo-700 print:text-sm">
              {formattedAvgDays} {avgDays === 1 ? 'dia' : 'dias'}
            </p>
          </div>
        </div>
      </div>

      <div className="mb-4 print:mb-3">
        <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
          Resumo de Todos os Cheques / Títulos da Operação ({transactions.length})
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-[10px] md:text-xs text-left border-collapse print:text-[9px]">
            <thead>
              <tr className="bg-slate-100 border-y border-slate-300 print:bg-slate-100 print:border-slate-800">
                <th className="px-2 py-1.5 font-black uppercase text-[8px]">Parc.</th>
                <th className="px-2 py-1.5 font-black uppercase text-[8px]">Tipo</th>
                <th className="px-2 py-1.5 font-black uppercase text-[8px]">Emitente</th>
                <th className="px-2 py-1.5 font-black uppercase text-[8px]">Banco</th>
                <th className="px-2 py-1.5 font-black uppercase text-[8px]">Ref. / Nº</th>
                <th className="px-2 py-1.5 font-black uppercase text-[8px]">Vencimento</th>
                <th className="px-2 py-1.5 font-black uppercase text-[8px] text-right">Bruto (R$)</th>
                <th className="px-2 py-1.5 font-black uppercase text-[8px] text-right text-rose-700">Desconto (R$)</th>
                <th className="px-2 py-1.5 font-black uppercase text-[8px] text-right text-emerald-700">Líquido (R$)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 print:divide-slate-400">
              {transactions.map((tx, i) => {
                const bank = banks.find(b => b.id === tx.bankId);
                const txDiscount = Math.max(0, tx.grossValue - tx.netValue);
                const days = getTxDays(tx);
                return (
                  <tr key={tx.id}>
                    <td className="px-2 py-1.5 font-bold whitespace-nowrap">{i + 1}/{transactions.length}</td>
                    <td className="px-2 py-1.5 uppercase font-medium text-[8px] whitespace-nowrap">
                      {tx.operationType === 'promissoria'
                        ? 'Promissória'
                        : tx.operationType === 'nota_fiscal'
                        ? 'N. Fiscal'
                        : 'Cheque'}
                    </td>
                    <td className="px-2 py-1.5 font-semibold text-slate-800">{tx.issuer || '-'}</td>
                    <td className="px-2 py-1.5">{bank ? `${bank.name} (${bank.code})` : '-'}</td>
                    <td className="px-2 py-1.5 font-mono text-slate-700">{tx.checkNumber || '-'}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {tx.dueDate
                        ? new Date(tx.dueDate.includes('T') ? tx.dueDate : tx.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')
                        : '-'}
                      {days > 0 ? <span className="ml-1 text-[8px] text-slate-500 font-semibold">({days}d)</span> : null}
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold whitespace-nowrap">
                      {formatBRL(tx.grossValue)}
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold text-rose-600 whitespace-nowrap">
                      -{formatBRL(txDiscount)}
                    </td>
                    <td className="px-2 py-1.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                      {formatBRL(tx.netValue)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 border-t-2 border-slate-300 font-black print:bg-slate-100 print:border-slate-800">
                <td colSpan={6} className="px-2 py-2 text-right uppercase text-[9px] text-slate-700">
                  Totais da Operação ({transactions.length} {transactions.length === 1 ? 'item' : 'itens'}):
                </td>
                <td className="px-2 py-2 text-right text-slate-900 whitespace-nowrap">
                  R$ {formatBRL(totalGross)}
                </td>
                <td className="px-2 py-2 text-right text-rose-700 whitespace-nowrap">
                  - R$ {formatBRL(totalDiscounted)}
                </td>
                <td className="px-2 py-2 text-right text-emerald-700 whitespace-nowrap">
                  R$ {formatBRL(totalNet)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* DESTAQUE DO RESUMO FINAL DA OPERAÇÃO */}
      <div
        className="mb-4 print:mb-3 rounded-xl border-2 border-slate-300 bg-slate-50 p-3 print:border-slate-800"
        style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
      >
        <p className="text-[9px] font-black text-slate-600 uppercase tracking-widest mb-2">
          Resumo Financeiro da Operação
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 print:grid-cols-4">
          <div className="bg-white border border-slate-300 rounded-lg p-2.5">
            <p className="text-[8px] font-black uppercase tracking-wider text-slate-500">Média de Dias</p>
            <p className="text-base md:text-lg font-black text-indigo-700 mt-0.5 print:text-sm">
              {formattedAvgDays} {avgDays === 1 ? 'dia' : 'dias'}
            </p>
            <p className="text-[8px] text-slate-500 mt-0.5">
              Base: {transactions.length} {transactions.length === 1 ? 'cheque' : 'cheques'}
            </p>
          </div>

          <div className="bg-white border border-slate-300 rounded-lg p-2.5">
            <p className="text-[8px] font-black uppercase tracking-wider text-slate-500">Valor Bruto (Soma)</p>
            <p className="text-base md:text-lg font-black text-slate-800 mt-0.5 print:text-sm">
              R$ {formatBRL(totalGross)}
            </p>
            <p className="text-[8px] text-slate-500 mt-0.5">
              Soma de todos os cheques
            </p>
          </div>

          <div className="bg-rose-50 border-2 border-rose-400 rounded-lg p-2.5 print:bg-rose-50 print:border-rose-600">
            <p className="text-[8px] font-black uppercase tracking-wider text-rose-700">
              Valor Descontado (Taxas)
            </p>
            <p className="text-base md:text-lg font-black text-rose-700 mt-0.5 print:text-sm">
              - R$ {formatBRL(totalDiscounted)}
            </p>
            <p className="text-[8px] font-bold text-rose-600 mt-0.5">
              Retido ({discountPct.toFixed(2).replace('.', ',')}% do bruto)
            </p>
          </div>

          <div className="bg-emerald-50 border-2 border-emerald-500 rounded-lg p-2.5 print:bg-emerald-50 print:border-emerald-700">
            <p className="text-[8px] font-black uppercase tracking-wider text-emerald-800">
              Valor Líquido Final
            </p>
            <p className="text-lg md:text-xl font-black text-emerald-700 mt-0.5 print:text-base">
              R$ {formatBRL(totalNet)}
            </p>
            <p className="text-[8px] font-bold text-emerald-700 mt-0.5">
              Saldo final após descontos
            </p>
          </div>
        </div>
      </div>

      <div
        className="grid grid-cols-2 gap-12 mt-8 md:mt-10 pb-2 print:mt-6 print:gap-8"
        style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
      >
        <div className="text-center pt-2 border-t border-slate-400 print:border-slate-800">
          <p className="text-[9px] font-bold text-slate-700 uppercase">{client?.name || 'Tomador / Cliente'}</p>
          <p className="text-[8px] text-slate-500 uppercase font-semibold">Assinatura de Quem Desconta</p>
        </div>
        <div className="text-center pt-2 border-t border-slate-400 print:border-slate-800">
          <p className="text-[9px] font-bold text-slate-700 uppercase">{settings.companyName || 'S.E.G'}</p>
          <p className="text-[8px] text-slate-500 uppercase font-semibold">Assinatura Autorizada — S.E.G</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="receipt-container p-2 md:p-4 max-w-4xl mx-auto">
      <div className="print:break-after-page print:mb-0" style={{ pageBreakAfter: 'always', breakAfter: 'page' }}>
        <ReceiptContent copyLabel="Via do Cliente" />
      </div>
      <div className="border-t-2 border-dashed border-slate-400 my-6 print:hidden opacity-50" />
      <div>
        <ReceiptContent copyLabel="Via da Empresa / Arquivo" />
      </div>
    </div>
  );
};
