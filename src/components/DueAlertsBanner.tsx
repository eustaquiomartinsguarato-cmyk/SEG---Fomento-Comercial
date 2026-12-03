/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  MessageCircle,
  Wallet,
  ArrowRight
} from 'lucide-react';
import { Expense, CrmLead, ScheduledMessage, View } from '../types';

interface DueAlertsBannerProps {
  expenses: Expense[];
  leads: CrmLead[];
  messages: ScheduledMessage[];
  onNavigate: (view: View) => void;
  onMarkExpensePaid: (expense: Expense) => void;
}

const getLocalTodayStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const diffDaysFromToday = (dateStr: string): number => {
  if (!dateStr) return 999;
  const base = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
  const target = new Date(base + 'T12:00:00');
  const today = new Date(getLocalTodayStr() + 'T12:00:00');
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
};

export const DueAlertsBanner: React.FC<DueAlertsBannerProps> = ({
  expenses,
  leads,
  messages,
  onNavigate,
  onMarkExpensePaid,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [minimized, setMinimized] = useState(false);

  const urgentExpenses = useMemo(() => {
    return expenses
      .filter(exp => exp.status === 'pending' && exp.dueDate)
      .map(exp => ({
        expense: exp,
        daysLeft: diffDaysFromToday(exp.dueDate),
      }))
      .filter(item => item.daysLeft <= 3)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [expenses]);

  const urgentFollowUps = useMemo(() => {
    return leads
      .filter(l => l.stage !== 'fechado' && l.stage !== 'perdido' && l.nextFollowUpAt)
      .map(l => ({
        lead: l,
        daysLeft: diffDaysFromToday(l.nextFollowUpAt!),
      }))
      .filter(item => item.daysLeft <= 0)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [leads]);

  const dueMessages = useMemo(() => {
    const nowMs = Date.now();
    return messages.filter(m => {
      if (m.status !== 'pending' || !m.scheduledFor) return false;
      const schedMs = new Date(m.scheduledFor).getTime();
      return !isNaN(schedMs) && schedMs <= nowMs;
    });
  }, [messages]);

  const totalAlerts = urgentExpenses.length + urgentFollowUps.length + dueMessages.length;

  if (totalAlerts === 0) return null;

  const overdueCount =
    urgentExpenses.filter(i => i.daysLeft <= 0).length +
    urgentFollowUps.length +
    dueMessages.length;

  const isCritical = overdueCount > 0;

  if (minimized) {
    return (
      <div className="mb-4 flex justify-end print:hidden">
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className={`inline-flex items-center gap-2.5 px-4 py-2 rounded-xl border-2 text-xs font-bold shadow-md transition-all animate-pulse ${
            isCritical
              ? 'bg-rose-50 border-rose-500 text-rose-700 hover:bg-rose-100'
              : 'bg-amber-50 border-amber-500 text-amber-800 hover:bg-amber-100'
          }`}
        >
          <span className="relative flex h-2.5 w-2.5">
            <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${isCritical ? 'bg-rose-500' : 'bg-amber-500'}`} />
            <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${isCritical ? 'bg-rose-600' : 'bg-amber-600'}`} />
          </span>
          <span>
            {totalAlerts} {totalAlerts === 1 ? 'compromisso vencendo' : 'compromissos vencendo'}
          </span>
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={`mb-6 rounded-2xl border-2 p-4 shadow-sm transition-all print:hidden ${
        isCritical
          ? 'bg-rose-50/90 border-rose-400 shadow-rose-100'
          : 'bg-amber-50/90 border-amber-400 shadow-amber-100'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`relative p-2.5 rounded-xl shrink-0 ${isCritical ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'} animate-pulse`}>
            <BellRing className="w-5 h-5" />
            <span className={`absolute -top-1 -right-1 flex h-4 w-4`}>
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${isCritical ? 'bg-rose-400' : 'bg-amber-300'}`} />
              <span className="relative inline-flex rounded-full h-4 w-4 bg-slate-900 text-white text-[9px] font-black items-center justify-center">
                {totalAlerts}
              </span>
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className={`text-sm font-extrabold tracking-tight ${isCritical ? 'text-rose-900' : 'text-amber-900'}`}>
                Atenção: Compromissos Vencendo ou Vencidos
              </h3>
              <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md ${
                isCritical ? 'bg-rose-200/80 text-rose-900' : 'bg-amber-200/80 text-amber-900'
              }`}>
                {isCritical ? 'Urgente' : 'Próximos 3 dias'}
              </span>
            </div>
            <p className={`text-xs mt-0.5 ${isCritical ? 'text-rose-700' : 'text-amber-800'}`}>
              {urgentExpenses.length > 0 && `${urgentExpenses.length} despesa(s)/compromisso(s)`}
              {urgentExpenses.length > 0 && (urgentFollowUps.length > 0 || dueMessages.length > 0) && ' · '}
              {urgentFollowUps.length > 0 && `${urgentFollowUps.length} follow-up(s) no CRM`}
              {urgentFollowUps.length > 0 && dueMessages.length > 0 && ' · '}
              {dueMessages.length > 0 && `${dueMessages.length} mensagem(ns) WhatsApp programada(s)`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {urgentExpenses.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                isCritical
                  ? 'bg-rose-600 text-white hover:bg-rose-700'
                  : 'bg-amber-600 text-white hover:bg-amber-700'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" /> Ver Despesas
            </button>
          )}
          {(urgentFollowUps.length > 0 || dueMessages.length > 0) && (
            <button
              type="button"
              onClick={() => onNavigate(dueMessages.length > 0 ? 'whatsapp-crm' : 'crm-kanban')}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
              {dueMessages.length > 0 ? 'Abrir WhatsApp' : 'Abrir CRM'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded(prev => !prev)}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white/80 border border-slate-200 text-slate-700 hover:bg-white flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            {expanded ? 'Ocultar Lista' : 'Detalhar'}
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-white/70 transition-colors"
            title="Minimizar aviso"
          >
            Minimizar
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-4 pt-3 border-t border-rose-200/70 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {urgentExpenses.map(({ expense, daysLeft }) => {
            const label =
              daysLeft < 0
                ? `Vencida há ${Math.abs(daysLeft)} dia(s)`
                : daysLeft === 0
                ? 'Vence HOJE'
                : `Vence em ${daysLeft} dia(s)`;
            return (
              <div
                key={expense.id}
                className="bg-white rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${daysLeft <= 0 ? 'text-rose-600' : 'text-amber-600'}`} />
                    <p className="text-xs font-bold text-slate-800 truncate">{expense.name}</p>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    <span className={`font-bold ${daysLeft <= 0 ? 'text-rose-600' : 'text-amber-700'}`}>{label}</span>
                    {' · '}
                    R$ {expense.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onMarkExpensePaid(expense)}
                  className="px-2.5 py-1.5 bg-emerald-600 text-white rounded-lg text-[10px] font-bold hover:bg-emerald-700 flex items-center gap-1 shrink-0 transition-colors"
                  title="Marcar como pago"
                >
                  <CheckCircle2 className="w-3 h-3" /> Pagar
                </button>
              </div>
            );
          })}

          {urgentFollowUps.map(({ lead, daysLeft }) => (
            <div
              key={lead.id}
              className="bg-white rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <p className="text-xs font-bold text-slate-800 truncate">Follow-up: {lead.name}</p>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {daysLeft < 0 ? 'Follow-up atrasado' : 'Follow-up hoje'} · {lead.subject || 'Contato CRM'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('crm-kanban')}
                className="px-2.5 py-1.5 bg-indigo-600 text-white rounded-lg text-[10px] font-bold hover:bg-indigo-700 flex items-center gap-1 shrink-0 transition-colors"
              >
                CRM <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          ))}

          {dueMessages.map(msg => (
            <div
              key={msg.id}
              className="bg-white rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <p className="text-xs font-bold text-slate-800 truncate">WhatsApp: {msg.recipientName}</p>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  Programada para {new Date(msg.scheduledFor).toLocaleString('pt-BR')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('whatsapp-crm')}
                className="px-2.5 py-1.5 bg-emerald-600 text-white rounded-lg text-[10px] font-bold hover:bg-emerald-700 flex items-center gap-1 shrink-0 transition-colors"
              >
                Enviar <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
