/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Plus,
  Search,
  Edit,
  Trash2,
  CheckCircle2,
  Paperclip,
  Eye,
  Download,
  X,
  AlertTriangle,
  Repeat,
  Calendar,
  FileText,
  Printer,
  RotateCcw
} from 'lucide-react';
import {
  Expense,
  ExpenseAttachment,
  ExpenseCategory,
  ExpenseRecurrence
} from '../types';
import { generateId } from '../lib/storage';

interface ExpenseManagerProps {
  expenses: Expense[];
  onSave: (expense: Expense) => Promise<void> | void;
  onDelete: (id: string) => Promise<void> | void;
}

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  advocacia: 'Advocacia',
  escritorio: 'Escritório',
  particular: 'Particular',
  outros: 'Outros',
};

const RECURRENCE_LABELS: Record<ExpenseRecurrence, string> = {
  none: 'Não recorrente (Única)',
  weekly: 'Semanal',
  monthly: 'Mensal',
  bimonthly: 'Bimestral',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  yearly: 'Anual',
};

const getLocalTodayStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const getDaysDiffFromToday = (dateStr: string) => {
  if (!dateStr) return 999;
  const target = new Date(dateStr + 'T12:00:00');
  const today = new Date(getLocalTodayStr() + 'T12:00:00');
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
};

export const getNextRecurrenceDate = (dateStr: string, freq: ExpenseRecurrence): string => {
  const base = new Date((dateStr || getLocalTodayStr()) + 'T12:00:00');
  if (freq === 'weekly') base.setDate(base.getDate() + 7);
  else if (freq === 'monthly') base.setMonth(base.getMonth() + 1);
  else if (freq === 'bimonthly') base.setMonth(base.getMonth() + 2);
  else if (freq === 'quarterly') base.setMonth(base.getMonth() + 3);
  else if (freq === 'semiannual') base.setMonth(base.getMonth() + 6);
  else if (freq === 'yearly') base.setFullYear(base.getFullYear() + 1);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
};

async function compressImageIfNeeded(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!file.type.startsWith('image/')) {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const ExpenseManager: React.FC<ExpenseManagerProps> = ({ expenses, onSave, onDelete }) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'urgent' | 'pending' | 'paid'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<Expense | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<{ expenseName: string; attachment: ExpenseAttachment } | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('escritorio');
  const [amountInput, setAmountInput] = useState('');
  const [dueDate, setDueDate] = useState(getLocalTodayStr());
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<ExpenseRecurrence>('monthly');
  const [status, setStatus] = useState<'pending' | 'paid'>('pending');
  const [description, setDescription] = useState('');
  const [observations, setObservations] = useState('');
  const [attachments, setAttachments] = useState<ExpenseAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const openAddModal = () => {
    setEditingExpense(null);
    setName('');
    setCategory(categoryFilter === 'all' ? 'escritorio' : categoryFilter);
    setAmountInput('');
    setDueDate(getLocalTodayStr());
    setIsRecurring(false);
    setRecurrenceFrequency('monthly');
    setStatus('pending');
    setDescription('');
    setObservations('');
    setAttachments([]);
    setAttachmentError('');
    setShowModal(true);
  };

  const openEditModal = (exp: Expense) => {
    setEditingExpense(exp);
    setName(exp.name);
    setCategory(exp.category);
    setAmountInput(exp.amount ? exp.amount.toString().replace('.', ',') : '');
    setDueDate(exp.dueDate);
    setIsRecurring(exp.isRecurring);
    setRecurrenceFrequency(exp.recurrenceFrequency === 'none' ? 'monthly' : exp.recurrenceFrequency);
    setStatus(exp.status);
    setDescription(exp.description || '');
    setObservations(exp.observations || '');
    setAttachments(exp.attachments || []);
    setAttachmentError('');
    setShowModal(true);
  };

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setAttachmentError('');
    const files = Array.from(e.target.files || []) as File[];
    if (files.length === 0) return;

    const currentTotalBytes = attachments.reduce((sum, a) => sum + a.dataUrl.length, 0);
    let runningBytes = currentTotalBytes;
    const added: ExpenseAttachment[] = [];

    for (const file of files) {
      if (!file.type.startsWith('image/') && file.size > 500 * 1024) {
        setAttachmentError(`O arquivo "${file.name}" excede 500KB para anexo em PDF/documento.`);
        continue;
      }
      try {
        const dataUrl = await compressImageIfNeeded(file);
        if (runningBytes + dataUrl.length > 750 * 1024) {
          setAttachmentError('Limite total de anexos nesta despesa (~750KB) atingido. Remova um anexo antigo ou reduza o arquivo.');
          break;
        }
        runningBytes += dataUrl.length;
        added.push({
          id: generateId(),
          name: file.name,
          type: file.type || 'application/octet-stream',
          size: file.size,
          dataUrl,
          uploadedAt: new Date().toISOString(),
        });
      } catch {
        setAttachmentError(`Erro ao processar "${file.name}".`);
      }
    }

    if (added.length > 0) {
      setAttachments(prev => [...prev, ...added]);
    }
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || !name.trim()) return;

    const parsedAmount = parseFloat(amountInput.replace(',', '.'));
    const numericAmount = isNaN(parsedAmount) ? 0 : Math.max(0, parsedAmount);

    setIsSaving(true);
    try {
      const payload: Expense = {
        id: editingExpense ? editingExpense.id : generateId(),
        name: name.trim(),
        category,
        amount: numericAmount,
        dueDate: dueDate || getLocalTodayStr(),
        isRecurring,
        recurrenceFrequency: isRecurring ? recurrenceFrequency : 'none',
        status,
        paidAt: status === 'paid' ? (editingExpense?.paidAt || new Date().toISOString()) : undefined,
        description: description.trim(),
        observations: observations.trim(),
        attachments,
        createdAt: editingExpense?.createdAt || new Date().toISOString(),
      };
      await onSave(payload);
      setShowModal(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleTogglePaid = async (exp: Expense) => {
    if (exp.status === 'pending') {
      await onSave({
        ...exp,
        status: 'paid',
        paidAt: new Date().toISOString(),
      });
      if (exp.isRecurring && exp.recurrenceFrequency !== 'none') {
        const nextDueDate = getNextRecurrenceDate(exp.dueDate, exp.recurrenceFrequency);
        const nextExpense: Expense = {
          ...exp,
          id: generateId(),
          dueDate: nextDueDate,
          status: 'pending',
          paidAt: undefined,
          attachments: [],
          createdAt: new Date().toISOString(),
        };
        await onSave(nextExpense);
      }
    } else {
      await onSave({
        ...exp,
        status: 'pending',
        paidAt: undefined,
      });
    }
  };

  const filteredExpenses = useMemo(() => {
    return expenses
      .filter(exp => {
        if (categoryFilter !== 'all' && exp.category !== categoryFilter) return false;
        const diff = getDaysDiffFromToday(exp.dueDate);
        if (statusFilter === 'paid' && exp.status !== 'paid') return false;
        if (statusFilter === 'pending' && exp.status !== 'pending') return false;
        if (statusFilter === 'urgent' && !(exp.status === 'pending' && diff <= 3)) return false;
        if (searchTerm.trim()) {
          const term = searchTerm.toLowerCase();
          const match =
            exp.name.toLowerCase().includes(term) ||
            (exp.description || '').toLowerCase().includes(term) ||
            (exp.observations || '').toLowerCase().includes(term);
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        return a.dueDate.localeCompare(b.dueDate);
      });
  }, [expenses, categoryFilter, statusFilter, searchTerm]);

  const metrics = useMemo(() => {
    const scope = categoryFilter === 'all' ? expenses : expenses.filter(e => e.category === categoryFilter);
    const total = scope.reduce((s, e) => s + e.amount, 0);
    const pending = scope.filter(e => e.status === 'pending').reduce((s, e) => s + e.amount, 0);
    const paid = scope.filter(e => e.status === 'paid').reduce((s, e) => s + e.amount, 0);
    const urgentItems = scope.filter(e => e.status === 'pending' && getDaysDiffFromToday(e.dueDate) <= 3);
    const urgentAmount = urgentItems.reduce((s, e) => s + e.amount, 0);
    return { total, pending, paid, urgentCount: urgentItems.length, urgentAmount };
  }, [expenses, categoryFilter]);

  const handleExportCSV = () => {
    const headers = ['Nome', 'Categoria', 'Valor', 'Vencimento', 'Recorrente', 'Frequencia', 'Status', 'Descricao', 'Observacoes'];
    const rows = filteredExpenses.map(e => [
      `"${(e.name || '').replace(/"/g, '""')}"`,
      CATEGORY_LABELS[e.category],
      e.amount.toFixed(2),
      e.dueDate,
      e.isRecurring ? 'Sim' : 'Não',
      RECURRENCE_LABELS[e.recurrenceFrequency],
      e.status === 'paid' ? 'Pago' : 'Pendente',
      `"${(e.description || '').replace(/"/g, '""')}"`,
      `"${(e.observations || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers, ...rows].map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `despesas_${categoryFilter}.csv`;
    link.click();
  };

  const handlePrintExpenses = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor, permita pop-ups para imprimir.');
      return;
    }
    const formatBRL = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const rowsHtml = filteredExpenses.map(e => `
      <tr>
        <td><strong>${esc(e.name)}</strong>${e.description ? `<br/><small style="color:#64748b">${esc(e.description)}</small>` : ''}</td>
        <td>${esc(CATEGORY_LABELS[e.category])}</td>
        <td>${e.dueDate ? new Date(e.dueDate + 'T12:00:00').toLocaleDateString('pt-BR') : '-'}</td>
        <td>${e.isRecurring ? esc(RECURRENCE_LABELS[e.recurrenceFrequency]) : 'Única'}</td>
        <td style="text-align:right; font-weight:700;">R$ ${formatBRL(e.amount)}</td>
        <td style="text-align:center;">${e.status === 'paid' ? 'PAGO' : 'PENDENTE'}</td>
      </tr>
    `).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>S.E.G - Despesas e Compromissos</title>
          <style>
            body { font-family: sans-serif; padding: 20px; color: #0f172a; }
            table { width: 100%; border-collapse: collapse; margin-top: 16px; }
            th, td { border: 1px solid #cbd5e1; padding: 8px; font-size: 11px; text-align: left; }
            th { background: #f8fafc; font-size: 10px; text-transform: uppercase; }
          </style>
        </head>
        <body>
          <h1 style="margin:0;">S.E.G — Despesas e Compromissos (${esc(categoryFilter === 'all' ? 'Todas' : CATEGORY_LABELS[categoryFilter])})</h1>
          <p style="font-size:11px; color:#64748b;">Emitido em ${new Date().toLocaleString('pt-BR')} · Total filtrado: R$ ${formatBRL(filteredExpenses.reduce((s, e) => s + e.amount, 0))}</p>
          <table>
            <thead>
              <tr>
                <th>Despesa / Descrição</th>
                <th>Categoria</th>
                <th>Vencimento</th>
                <th>Recorrência</th>
                <th style="text-align:right;">Valor</th>
                <th style="text-align:center;">Status</th>
              </tr>
            </thead>
            <tbody>${rowsHtml || '<tr><td colspan="6" style="text-align:center;">Nenhuma despesa encontrada.</td></tr>'}</tbody>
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
          <h1 className="text-2xl font-bold text-slate-800">Despesas e Compromissos</h1>
          <p className="text-slate-500 text-sm">Gerencie contas fixas, recorrentes, comprovantes e alertas de vencimento.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePrintExpenses}
            className="px-3 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl font-semibold text-xs flex items-center gap-2 hover:bg-slate-50 transition-colors"
          >
            <Printer className="w-4 h-4" /> Imprimir
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl font-semibold text-xs flex items-center gap-2 hover:bg-slate-50 transition-colors"
          >
            <Download className="w-4 h-4" /> Exportar CSV
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="bg-brand-primary text-white px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 shadow-sm hover:bg-indigo-600 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Nova Despesa
          </button>
        </div>
      </header>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <p className="text-xs font-semibold text-slate-500">Total Filtrado</p>
          <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
            R$ {metrics.total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <p className="text-xs font-semibold text-slate-500">A Pagar (Pendentes)</p>
          <p className="text-xl font-bold text-amber-700 mt-1 tabular-nums">
            R$ {metrics.pending.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div className={`p-5 rounded-2xl border ${metrics.urgentCount > 0 ? 'bg-rose-50 border-rose-300' : 'bg-white border-slate-200'}`}>
          <div className="flex items-center justify-between">
            <p className={`text-xs font-semibold ${metrics.urgentCount > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
              Vencidos / Próximos 3d
            </p>
            {metrics.urgentCount > 0 && (
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-rose-600 animate-ping" />
            )}
          </div>
          <p className={`text-xl font-bold mt-1 tabular-nums ${metrics.urgentCount > 0 ? 'text-rose-700' : 'text-slate-800'}`}>
            R$ {metrics.urgentAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">{metrics.urgentCount} compromisso(s)</p>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <p className="text-xs font-semibold text-slate-500">Total Pago</p>
          <p className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">
            R$ {metrics.paid.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      {/* Filters & Category Tabs */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
          {([
            { id: 'all', label: 'Todas' },
            { id: 'advocacia', label: 'Advocacia' },
            { id: 'escritorio', label: 'Escritório' },
            { id: 'particular', label: 'Particular' },
            { id: 'outros', label: 'Outros' },
          ] as const).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                categoryFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 flex-1 justify-end">
          <div className="relative min-w-[220px] flex-1 max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar despesa ou observação..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-brand-primary"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-brand-primary"
          >
            <option value="all">Todos Status</option>
            <option value="urgent">Vencidos / Vence em breve</option>
            <option value="pending">Pendentes</option>
            <option value="paid">Pagos</option>
          </select>
        </div>
      </div>

      {/* Expenses Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-xs">
              <tr>
                <th className="px-5 py-3.5">Despesa / Descrição</th>
                <th className="px-5 py-3.5">Categoria</th>
                <th className="px-5 py-3.5">Vencimento</th>
                <th className="px-5 py-3.5">Recorrência</th>
                <th className="px-5 py-3.5 text-center">Comprovantes</th>
                <th className="px-5 py-3.5 text-right">Valor</th>
                <th className="px-5 py-3.5 text-center">Situação</th>
                <th className="px-5 py-3.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-16 text-center">
                    <p className="text-sm font-semibold text-slate-600">Nenhuma despesa cadastrada neste filtro.</p>
                    <p className="text-xs text-slate-400 mt-1">Cadastre despesas fixas ou avulsas com comprovantes e lembretes de vencimento.</p>
                    <button
                      type="button"
                      onClick={openAddModal}
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-brand-primary text-white rounded-xl text-xs font-bold hover:bg-indigo-600 transition-colors"
                    >
                      <Plus className="w-4 h-4" /> Adicionar Primeira Despesa
                    </button>
                  </td>
                </tr>
              ) : (
                filteredExpenses.map(exp => {
                  const daysLeft = getDaysDiffFromToday(exp.dueDate);
                  const isOverdue = exp.status === 'pending' && daysLeft < 0;
                  const isDueToday = exp.status === 'pending' && daysLeft === 0;
                  const isDueSoon = exp.status === 'pending' && daysLeft > 0 && daysLeft <= 3;

                  return (
                    <tr
                      key={exp.id}
                      className={`transition-colors hover:bg-slate-50/70 ${
                        isOverdue || isDueToday ? 'bg-rose-50/40' : isDueSoon ? 'bg-amber-50/30' : ''
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-bold text-slate-800">{exp.name}</div>
                        {exp.description && (
                          <div className="text-xs text-slate-500 mt-0.5 line-clamp-1">{exp.description}</div>
                        )}
                        {exp.observations && (
                          <div className="text-[11px] text-slate-400 mt-0.5 italic line-clamp-1">Obs: {exp.observations}</div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs font-semibold text-slate-600">
                        {CATEGORY_LABELS[exp.category]}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="text-xs font-semibold text-slate-800 tabular-nums">
                          {exp.dueDate ? new Date(exp.dueDate + 'T12:00:00').toLocaleDateString('pt-BR') : '-'}
                        </div>
                        {exp.status === 'pending' && daysLeft <= 3 && (
                          <div className={`text-[11px] font-bold flex items-center gap-1 mt-0.5 ${
                            isOverdue || isDueToday ? 'text-rose-600 animate-pulse' : 'text-amber-700'
                          }`}>
                            <AlertTriangle className="w-3 h-3" />
                            {isOverdue ? `Atrasada (${Math.abs(daysLeft)}d)` : isDueToday ? 'Vence hoje' : `Faltam ${daysLeft}d`}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        {exp.isRecurring ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-indigo-700">
                            <Repeat className="w-3.5 h-3.5" />
                            {RECURRENCE_LABELS[exp.recurrenceFrequency]}
                          </span>
                        ) : (
                          <span className="text-slate-400">Única</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        {exp.attachments && exp.attachments.length > 0 ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment({ expenseName: exp.name, attachment: exp.attachments![0] })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 rounded-lg text-xs font-semibold transition-colors"
                              title="Ver comprovante"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                              {exp.attachments.length}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-300">-</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        R$ {exp.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3.5 text-center whitespace-nowrap">
                        {exp.status === 'paid' ? (
                          <span className="text-xs font-bold text-emerald-700">Pago</span>
                        ) : isOverdue ? (
                          <span className="text-xs font-bold text-rose-600">Vencido</span>
                        ) : isDueToday ? (
                          <span className="text-xs font-bold text-rose-600">Vence Hoje</span>
                        ) : (
                          <span className="text-xs font-bold text-amber-700">Pendente</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleTogglePaid(exp)}
                            className={`p-2 rounded-lg transition-colors ${
                              exp.status === 'pending'
                                ? 'text-emerald-600 hover:bg-emerald-50'
                                : 'text-slate-500 hover:bg-slate-100'
                            }`}
                            title={exp.status === 'pending' ? 'Marcar como Pago' : 'Reabrir para Pendente'}
                          >
                            {exp.status === 'pending' ? <CheckCircle2 className="w-4 h-4" /> : <RotateCcw className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(exp)}
                            className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                            title="Editar Despesa"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingExpense(exp)}
                            className="p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="Excluir Despesa"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD / EDIT MODAL */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[120] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden my-8">
            <div className="p-6 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingExpense ? 'Editar Despesa / Compromisso' : 'Nova Despesa / Compromisso'}
                </h2>
                <p className="text-xs text-slate-500">Informe dados, recorrência e anexe comprovantes.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-200/60 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2 space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Nome da Despesa / Compromisso</label>
                  <input
                    required
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Aluguel do Escritório, Custas Processuais, Internet..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Categoria</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:border-brand-primary"
                  >
                    <option value="advocacia">Advocacia</option>
                    <option value="escritorio">Escritório</option>
                    <option value="particular">Particular</option>
                    <option value="outros">Outros</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Valor (R$)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={amountInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '' || /^[0-9]*[.,]?[0-9]*$/.test(val)) {
                        setAmountInput(val);
                      }
                    }}
                    placeholder="0,00"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:border-brand-primary tabular-nums"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Data / Vencimento
                  </label>
                  <input
                    required
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:border-brand-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Situação</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'pending' | 'paid')}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:border-brand-primary"
                  >
                    <option value="pending">Pendente (A Pagar)</option>
                    <option value="paid">Pago</option>
                  </select>
                </div>

                {/* Recurrence Toggle */}
                <div className="md:col-span-2 p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap items-center justify-between gap-4">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isRecurring}
                      onChange={(e) => setIsRecurring(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div>
                      <span className="text-xs font-bold text-slate-800 block">Despesa Recorrente</span>
                      <span className="text-[11px] text-slate-500">Ao marcar como pago, gera automaticamente o próximo vencimento.</span>
                    </div>
                  </label>

                  {isRecurring && (
                    <select
                      value={recurrenceFrequency}
                      onChange={(e) => setRecurrenceFrequency(e.target.value as ExpenseRecurrence)}
                      className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-brand-primary"
                    >
                      <option value="weekly">Semanal</option>
                      <option value="monthly">Mensal</option>
                      <option value="bimonthly">Bimestral</option>
                      <option value="quarterly">Trimestral</option>
                      <option value="semiannual">Semestral</option>
                      <option value="yearly">Anual</option>
                    </select>
                  )}
                </div>

                <div className="md:col-span-2 space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Descrição</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Detalhes do pagamento, beneficiário ou nº do boleto..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  />
                </div>

                <div className="md:col-span-2 space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Observações</label>
                  <textarea
                    value={observations}
                    onChange={(e) => setObservations(e.target.value)}
                    rows={2}
                    placeholder="Anotações extras..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary resize-none"
                  />
                </div>

                {/* Attachments Upload & List */}
                <div className="md:col-span-2 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5" /> Comprovantes e Anexos
                    </label>
                    <label className="cursor-pointer px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-xs font-bold transition-colors">
                      + Anexar Arquivo / Foto
                      <input
                        type="file"
                        multiple
                        accept="image/*,.pdf"
                        onChange={handleAttachmentUpload}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {attachmentError && (
                    <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl">
                      {attachmentError}
                    </p>
                  )}

                  {attachments.length > 0 ? (
                    <div className="space-y-2">
                      {attachments.map(att => (
                        <div key={att.id} className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-800 truncate">{att.name}</p>
                              <p className="text-[10px] text-slate-400">{Math.max(1, Math.round(att.size / 1024))} KB</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment({ expenseName: name || 'Comprovante', attachment: att })}
                              className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-lg hover:bg-white transition-colors"
                              title="Visualizar"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setAttachments(prev => prev.filter(a => a.id !== att.id))}
                              className="p-1.5 text-slate-500 hover:text-rose-600 rounded-lg hover:bg-white transition-colors"
                              title="Remover anexo"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">Nenhum comprovante anexado (imagens são otimizadas automaticamente).</p>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-5 py-2.5 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-xs hover:bg-indigo-600 transition-colors shadow-sm disabled:opacity-60"
                >
                  {isSaving ? 'Salvando...' : editingExpense ? 'Salvar Alterações' : 'Cadastrar Despesa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deletingExpense && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[130] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-slate-100 bg-rose-50 flex items-center gap-3">
              <div className="p-2.5 bg-rose-100 text-rose-600 rounded-xl">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">Excluir Despesa?</h2>
                <p className="text-xs text-rose-700 font-semibold">Esta ação não poderá ser desfeita.</p>
              </div>
            </div>
            <div className="p-6 space-y-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs space-y-1.5">
                <div className="flex justify-between"><span className="text-slate-500">Nome:</span> <span className="font-bold text-slate-800">{deletingExpense.name}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Categoria:</span> <span className="font-semibold">{CATEGORY_LABELS[deletingExpense.category]}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Valor:</span> <span className="font-bold text-rose-600">R$ {deletingExpense.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span></div>
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setDeletingExpense(null)}
                  className="flex-1 py-2.5 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onDelete(deletingExpense.id);
                    setDeletingExpense(null);
                  }}
                  className="flex-1 py-2.5 bg-rose-600 text-white rounded-xl font-bold text-xs hover:bg-rose-700"
                >
                  Sim, Excluir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ATTACHMENT PREVIEW MODAL */}
      {previewAttachment && (
        <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-sm z-[135] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-3xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">{previewAttachment.expenseName}</h3>
                <p className="text-xs text-slate-500 truncate">{previewAttachment.attachment.name}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewAttachment.attachment.dataUrl}
                  download={previewAttachment.attachment.name}
                  className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 hover:bg-slate-900"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-700 rounded-lg hover:bg-slate-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-slate-100 flex-1 overflow-auto flex items-center justify-center">
              {previewAttachment.attachment.type.startsWith('image/') ? (
                <img
                  src={previewAttachment.attachment.dataUrl}
                  alt={previewAttachment.attachment.name}
                  className="max-w-full max-h-[70vh] rounded-xl shadow-md object-contain"
                />
              ) : (
                <iframe
                  src={previewAttachment.attachment.dataUrl}
                  title={previewAttachment.attachment.name}
                  className="w-full h-[70vh] rounded-xl bg-white border border-slate-200"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
