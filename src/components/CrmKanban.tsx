/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Plus,
  Search,
  MessageCircle,
  Clock,
  ChevronLeft,
  ChevronRight,
  Trash2,
  X,
  AlertTriangle,
  UserPlus,
  Send,
  CalendarClock,
  Star
} from 'lucide-react';
import {
  Client,
  CrmLead,
  CrmStage,
  CrmQualification,
  CrmActivity,
  ScheduledMessage
} from '../types';
import { generateId } from '../lib/storage';

interface CrmKanbanProps {
  leads: CrmLead[];
  clients: Client[];
  onSaveLead: (lead: CrmLead) => Promise<void> | void;
  onDeleteLead: (id: string) => Promise<void> | void;
  onConvertToClient: (client: Client) => Promise<void> | void;
  onScheduleMessage: (msg: ScheduledMessage) => Promise<void> | void;
  onOpenWhatsAppTab: () => void;
  onOpenWhatsAppChat?: (lead: CrmLead) => void;
}

const STAGES: { id: CrmStage; label: string; color: string }[] = [
  { id: 'novo_contato', label: 'Novo Contato', color: 'border-slate-300' },
  { id: 'qualificacao', label: 'Qualificação', color: 'border-indigo-400' },
  { id: 'proposta', label: 'Proposta / Taxa', color: 'border-amber-400' },
  { id: 'follow_up', label: 'Follow-up', color: 'border-blue-400' },
  { id: 'fechado', label: 'Fechado / Ativo', color: 'border-emerald-500' },
  { id: 'perdido', label: 'Arquivado', color: 'border-rose-300' },
];

const QUALIFICATION_META: Record<CrmQualification, { label: string; textClass: string }> = {
  frio: { label: 'Frio', textClass: 'text-slate-500' },
  morno: { label: 'Morno', textClass: 'text-amber-700' },
  quente: { label: 'Quente', textClass: 'text-rose-600' },
  vip: { label: 'VIP', textClass: 'text-indigo-700' },
};

const PRESET_SUBJECTS = [
  'Captação de Borderô',
  'Desconto de Cheques',
  'Renovação de Limite',
  'Cobrança / Regularização',
  'Prospecção / Novo Cliente',
  'Atendimento VIP',
];

const getLocalTodayStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const isFollowUpDue = (dateStr?: string) => {
  if (!dateStr) return false;
  const base = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
  return base <= getLocalTodayStr();
};

export const CrmKanban: React.FC<CrmKanbanProps> = ({
  leads,
  clients,
  onSaveLead,
  onDeleteLead,
  onConvertToClient,
  onScheduleMessage,
  onOpenWhatsAppTab,
  onOpenWhatsAppChat,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [qualFilter, setQualFilter] = useState<'all' | CrmQualification>('all');
  const [viewMode, setViewMode] = useState<'kanban' | 'funnel'>('kanban');
  const [draggingId, setDraggingId] = useState<string | null>(null);

  // Modal states
  const [showLeadModal, setShowLeadModal] = useState(false);
  const [editingLead, setEditingLead] = useState<CrmLead | null>(null);
  const [deletingLead, setDeletingLead] = useState<CrmLead | null>(null);
  const [quickScheduleLead, setQuickScheduleLead] = useState<CrmLead | null>(null);

  // Lead form fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [document, setDocument] = useState('');
  const [linkedClientId, setLinkedClientId] = useState('');
  const [subject, setSubject] = useState('Desconto de Cheques');
  const [stage, setStage] = useState<CrmStage>('novo_contato');
  const [qualification, setQualification] = useState<CrmQualification>('morno');
  const [score, setScore] = useState(50);
  const [estimatedValue, setEstimatedValue] = useState('');
  const [origin, setOrigin] = useState('WhatsApp');
  const [nextFollowUpAt, setNextFollowUpAt] = useState('');
  const [nextFollowUpNote, setNextFollowUpNote] = useState('');
  const [notes, setNotes] = useState('');
  const [newActivityText, setNewActivityText] = useState('');
  const [activities, setActivities] = useState<CrmActivity[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  // Quick WhatsApp schedule modal fields
  const [schedText, setSchedText] = useState('');
  const [schedDateTime, setSchedDateTime] = useState('');

  const availableSubjects = useMemo(() => {
    const set = new Set<string>(PRESET_SUBJECTS);
    leads.forEach(l => {
      if (l.subject) set.add(l.subject);
    });
    return Array.from(set);
  }, [leads]);

  const filteredLeads = useMemo(() => {
    return leads.filter(l => {
      if (subjectFilter !== 'all' && l.subject !== subjectFilter) return false;
      if (qualFilter !== 'all' && l.qualification !== qualFilter) return false;
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const hit =
          l.name.toLowerCase().includes(term) ||
          (l.phone || '').includes(term) ||
          (l.subject || '').toLowerCase().includes(term) ||
          (l.notes || '').toLowerCase().includes(term);
        if (!hit) return false;
      }
      return true;
    });
  }, [leads, subjectFilter, qualFilter, searchTerm]);

  const metrics = useMemo(() => {
    const active = leads.filter(l => l.stage !== 'perdido');
    const pipelineValue = active.reduce((s, l) => s + (l.estimatedValue || 0), 0);
    const hotOrVip = active.filter(l => l.qualification === 'quente' || l.qualification === 'vip').length;
    const dueFollowUps = active.filter(l => l.stage !== 'fechado' && isFollowUpDue(l.nextFollowUpAt)).length;
    const closedCount = leads.filter(l => l.stage === 'fechado').length;
    const conversionPct = leads.length > 0 ? (closedCount / leads.length) * 100 : 0;
    return { total: leads.length, pipelineValue, hotOrVip, dueFollowUps, conversionPct };
  }, [leads]);

  const openAddModal = (initialStage: CrmStage = 'novo_contato') => {
    setEditingLead(null);
    setName('');
    setPhone('');
    setEmail('');
    setDocument('');
    setLinkedClientId('');
    setSubject('Desconto de Cheques');
    setStage(initialStage);
    setQualification('morno');
    setScore(60);
    setEstimatedValue('');
    setOrigin('WhatsApp');
    setNextFollowUpAt('');
    setNextFollowUpNote('');
    setNotes('');
    setActivities([]);
    setNewActivityText('');
    setShowLeadModal(true);
  };

  const openEditModal = (lead: CrmLead) => {
    setEditingLead(lead);
    setName(lead.name);
    setPhone(lead.phone || '');
    setEmail(lead.email || '');
    setDocument(lead.document || '');
    setLinkedClientId(lead.clientId || '');
    setSubject(lead.subject || 'Desconto de Cheques');
    setStage(lead.stage);
    setQualification(lead.qualification);
    setScore(lead.score ?? 50);
    setEstimatedValue(lead.estimatedValue ? lead.estimatedValue.toString().replace('.', ',') : '');
    setOrigin(lead.origin || 'WhatsApp');
    setNextFollowUpAt(lead.nextFollowUpAt || '');
    setNextFollowUpNote(lead.nextFollowUpNote || '');
    setNotes(lead.notes || '');
    setActivities(lead.activities || []);
    setNewActivityText('');
    setShowLeadModal(true);
  };

  const handleImportClient = (clientId: string) => {
    setLinkedClientId(clientId);
    const client = clients.find(c => c.id === clientId);
    if (client) {
      setName(client.name || '');
      setPhone(client.phone || '');
      setEmail(client.email || '');
      setDocument(client.document || '');
      if (client.creditLimit > 0 && !estimatedValue) {
        setEstimatedValue(String(client.creditLimit));
      }
      setScore(prev => Math.max(prev, 75));
    }
  };

  const handleMoveStage = async (lead: CrmLead, targetStage: CrmStage) => {
    if (lead.stage === targetStage) return;
    const stageName = STAGES.find(s => s.id === targetStage)?.label || targetStage;
    const updatedActivities: CrmActivity[] = [
      {
        id: generateId(),
        type: 'etapa' as const,
        description: `Movido para "${stageName}"`,
        createdAt: new Date().toISOString(),
      },
      ...(lead.activities || []),
    ].slice(0, 25);

    await onSaveLead({
      ...lead,
      stage: targetStage,
      activities: updatedActivities,
    });
  };

  const handleSubmitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || !name.trim()) return;

    const parsedVal = parseFloat(estimatedValue.replace(',', '.'));
    const numericValue = isNaN(parsedVal) ? 0 : Math.max(0, parsedVal);

    let updatedActivities = [...activities];
    if (newActivityText.trim()) {
      updatedActivities = [
        {
          id: generateId(),
          type: 'nota',
          description: newActivityText.trim(),
          createdAt: new Date().toISOString(),
        },
        ...updatedActivities,
      ].slice(0, 25);
    }

    setIsSaving(true);
    try {
      const payload: CrmLead = {
        id: editingLead ? editingLead.id : generateId(),
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        document: document.trim(),
        clientId: linkedClientId || undefined,
        subject: subject.trim() || 'Geral',
        stage,
        qualification,
        score: Math.min(100, Math.max(0, Number(score) || 0)),
        estimatedValue: numericValue,
        origin: origin.trim() || 'WhatsApp',
        nextFollowUpAt: nextFollowUpAt || undefined,
        nextFollowUpNote: nextFollowUpNote.trim() || undefined,
        notes: notes.trim(),
        activities: updatedActivities,
        createdAt: editingLead?.createdAt || new Date().toISOString(),
      };
      await onSaveLead(payload);
      setShowLeadModal(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleConvertLeadToClient = async () => {
    if (!name.trim()) return;
    const newClientId = generateId();
    const parsedVal = parseFloat(estimatedValue.replace(',', '.'));
    const creditLimit = isNaN(parsedVal) ? 0 : Math.max(0, parsedVal);

    const newClient: Client = {
      id: newClientId,
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      document: document.trim(),
      address: '',
      creditLimit,
      status: 'active',
      observations: `Convertido do CRM (${subject}). ${notes}`.trim(),
      createdAt: new Date().toISOString(),
    };
    await onConvertToClient(newClient);
    setLinkedClientId(newClientId);
    setStage('fechado');
    setActivities(prev => [
      {
        id: generateId(),
        type: 'nota',
        description: 'Lead convertido em Cliente ativo no sistema.',
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const openDirectWhatsApp = async (lead: CrmLead) => {
    const cleanDigits = (lead.phone || '').replace(/\D/g, '');
    if (!cleanDigits) {
      openEditModal(lead);
      return;
    }
    if (onOpenWhatsAppChat) {
      onOpenWhatsAppChat(lead);
      return;
    }
    const normalized = cleanDigits.startsWith('55') ? cleanDigits : `55${cleanDigits}`;
    const text = `Olá ${lead.name}, tudo bem? Aqui é da S.E.G sobre ${lead.subject || 'sua operação'}.`;
    window.open(`https://wa.me/${normalized}?text=${encodeURIComponent(text)}`, '_blank');
    await onSaveLead({
      ...lead,
      activities: [
        {
          id: generateId(),
          type: 'whatsapp',
          description: 'Conversa iniciada via WhatsApp Web.',
          createdAt: new Date().toISOString(),
        },
        ...(lead.activities || []),
      ].slice(0, 25),
    });
  };

  const openQuickSchedule = (lead: CrmLead) => {
    setQuickScheduleLead(lead);
    setSchedText(`Olá ${lead.name}, tudo bem? Passando para dar retorno sobre ${lead.subject || 'nosso atendimento'}.`);
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const localIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}T09:00`;
    setSchedDateTime(localIso);
  };

  const handleConfirmQuickSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickScheduleLead || !schedText.trim() || !schedDateTime) return;
    await onScheduleMessage({
      id: generateId(),
      leadId: quickScheduleLead.id,
      clientId: quickScheduleLead.clientId,
      recipientName: quickScheduleLead.name,
      phone: quickScheduleLead.phone,
      message: schedText.trim(),
      category: 'follow_up',
      scheduledFor: schedDateTime,
      recurrence: 'once',
      status: 'pending',
      createdAt: new Date().toISOString(),
    });
    await onSaveLead({
      ...quickScheduleLead,
      activities: [
        {
          id: generateId(),
          type: 'follow_up',
          description: `Mensagem programada para ${new Date(schedDateTime).toLocaleString('pt-BR')}`,
          createdAt: new Date().toISOString(),
        },
        ...(quickScheduleLead.activities || []),
      ].slice(0, 25),
    });
    setQuickScheduleLead(null);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">CRM Kanban e Funil</h1>
          <p className="text-slate-500 text-sm">Organize assuntos, qualifique contatos, acompanhe follow-ups e converta novos clientes.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode('funnel')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                viewMode === 'funnel' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Funil / Lista
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenWhatsAppTab}
            className="px-3.5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 flex items-center gap-1.5 transition-colors"
          >
            <MessageCircle className="w-4 h-4" /> WhatsApp & Fila
          </button>
          <button
            type="button"
            onClick={() => openAddModal('novo_contato')}
            className="px-4 py-2 bg-brand-primary text-white rounded-xl text-xs font-bold hover:bg-indigo-600 flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" /> Novo Contato
          </button>
        </div>
      </header>

      {/* Funnel KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-xs font-semibold text-slate-500">Contatos no Funil</p>
          <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{metrics.total}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-xs font-semibold text-slate-500">Potencial Estimado</p>
          <p className="text-xl font-bold text-indigo-700 mt-1 tabular-nums">
            R$ {metrics.pipelineValue.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}
          </p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-xs font-semibold text-slate-500">Quentes / VIP</p>
          <p className="text-xl font-bold text-rose-600 mt-1 tabular-nums">{metrics.hotOrVip}</p>
        </div>
        <div className={`p-4 rounded-2xl border ${metrics.dueFollowUps > 0 ? 'bg-amber-50 border-amber-400' : 'bg-white border-slate-200'}`}>
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-600">Follow-ups Hoje</p>
            {metrics.dueFollowUps > 0 && <span className="h-2.5 w-2.5 rounded-full bg-amber-500 animate-ping" />}
          </div>
          <p className={`text-xl font-bold mt-1 tabular-nums ${metrics.dueFollowUps > 0 ? 'text-amber-800' : 'text-slate-900'}`}>
            {metrics.dueFollowUps}
          </p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 col-span-2 lg:col-span-1">
          <p className="text-xs font-semibold text-slate-500">Taxa de Conversão</p>
          <p className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">{metrics.conversionPct.toFixed(0)}%</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar contato, telefone ou assunto..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-brand-primary"
          />
        </div>
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-brand-primary"
        >
          <option value="all">Todos os Assuntos</option>
          {availableSubjects.map(subj => (
            <option key={subj} value={subj}>{subj}</option>
          ))}
        </select>
        <select
          value={qualFilter}
          onChange={(e) => setQualFilter(e.target.value as any)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-brand-primary"
        >
          <option value="all">Todas Qualificações</option>
          <option value="vip">VIP</option>
          <option value="quente">Quente</option>
          <option value="morno">Morno</option>
          <option value="frio">Frio</option>
        </select>
      </div>

      {/* KANBAN VIEW */}
      {viewMode === 'kanban' ? (
        <div className="flex gap-4 overflow-x-auto pb-4 custom-scrollbar">
          {STAGES.map((col, colIndex) => {
            const colLeads = filteredLeads.filter(l => l.stage === col.id);
            const colTotal = colLeads.reduce((s, l) => s + (l.estimatedValue || 0), 0);

            return (
              <div
                key={col.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggingId) {
                    const dragged = leads.find(l => l.id === draggingId);
                    if (dragged) handleMoveStage(dragged, col.id);
                    setDraggingId(null);
                  }
                }}
                className={`w-72 md:w-80 shrink-0 bg-slate-100/80 rounded-2xl border-t-4 ${col.color} border-x border-b border-slate-200 flex flex-col max-h-[72vh]`}
              >
                <div className="p-3.5 border-b border-slate-200 flex items-center justify-between bg-white rounded-t-xl">
                  <div>
                    <h3 className="text-xs font-bold text-slate-800">{col.label}</h3>
                    <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      {colLeads.length} · R$ {colTotal.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAddModal(col.id)}
                    className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                    title={`Adicionar em ${col.label}`}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1 custom-scrollbar">
                  {colLeads.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      Arraste ou adicione um card aqui
                    </div>
                  ) : (
                    colLeads.map(lead => {
                      const followUpUrgent = lead.stage !== 'fechado' && lead.stage !== 'perdido' && isFollowUpDue(lead.nextFollowUpAt);
                      const qualMeta = QUALIFICATION_META[lead.qualification] || QUALIFICATION_META.morno;

                      return (
                        <div
                          key={lead.id}
                          draggable
                          onDragStart={() => setDraggingId(lead.id)}
                          onDragEnd={() => setDraggingId(null)}
                          onClick={() => openEditModal(lead)}
                          className={`bg-white p-3.5 rounded-xl border transition-all cursor-pointer hover:border-indigo-300 ${
                            followUpUrgent ? 'border-amber-400 ring-1 ring-amber-300' : 'border-slate-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-sm font-bold text-slate-900 leading-snug">{lead.name}</h4>
                            <span className={`text-[11px] font-bold shrink-0 ${qualMeta.textClass}`}>
                              {qualMeta.label} · {lead.score}
                            </span>
                          </div>

                          <p className="text-xs text-slate-500 mt-1">
                            {lead.subject || 'Sem assunto'}
                            {lead.origin ? ` · ${lead.origin}` : ''}
                          </p>

                          <div className="flex items-center justify-between mt-2.5 text-xs tabular-nums">
                            <span className="font-bold text-slate-800">
                              R$ {(lead.estimatedValue || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </span>
                            {lead.phone && <span className="text-slate-500 font-mono text-[11px]">{lead.phone}</span>}
                          </div>

                          {lead.nextFollowUpAt && (
                            <div className={`mt-2 flex items-center gap-1.5 text-[11px] font-semibold ${
                              followUpUrgent ? 'text-rose-600 animate-pulse' : 'text-slate-500'
                            }`}>
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                Follow-up: {new Date(lead.nextFollowUpAt.includes('T') ? lead.nextFollowUpAt : lead.nextFollowUpAt + 'T12:00:00').toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                          )}

                          <div
                            className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openDirectWhatsApp(lead)}
                                className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                                title="Abrir WhatsApp"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openQuickSchedule(lead)}
                                className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                title="Programar Mensagem"
                              >
                                <CalendarClock className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={colIndex === 0}
                                onClick={() => handleMoveStage(lead, STAGES[colIndex - 1].id)}
                                className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-25 rounded hover:bg-slate-100"
                                title="Mover para etapa anterior"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={colIndex === STAGES.length - 1}
                                onClick={() => handleMoveStage(lead, STAGES[colIndex + 1].id)}
                                className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-25 rounded hover:bg-slate-100"
                                title="Avançar etapa"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* FUNNEL & LIST VIEW */
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-3">
            <h3 className="text-sm font-bold text-slate-800">Conversão por Etapa do Funil</h3>
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              {STAGES.map(st => {
                const count = filteredLeads.filter(l => l.stage === st.id).length;
                const val = filteredLeads.filter(l => l.stage === st.id).reduce((s, l) => s + (l.estimatedValue || 0), 0);
                return (
                  <div key={st.id} className={`p-3 rounded-xl bg-slate-50 border-t-4 ${st.color} border-x border-b border-slate-200`}>
                    <p className="text-xs font-bold text-slate-700">{st.label}</p>
                    <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">{count}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">R$ {val.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-xs">
                  <tr>
                    <th className="px-5 py-3">Contato / Assunto</th>
                    <th className="px-5 py-3">Etapa</th>
                    <th className="px-5 py-3">Qualificação</th>
                    <th className="px-5 py-3">Follow-up</th>
                    <th className="px-5 py-3 text-right">Potencial (R$)</th>
                    <th className="px-5 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLeads.map(lead => {
                    const stLabel = STAGES.find(s => s.id === lead.stage)?.label || lead.stage;
                    const qMeta = QUALIFICATION_META[lead.qualification] || QUALIFICATION_META.morno;
                    return (
                      <tr key={lead.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="font-bold text-slate-800">{lead.name}</div>
                          <div className="text-xs text-slate-500">{lead.subject} · {lead.phone || 'Sem telefone'}</div>
                        </td>
                        <td className="px-5 py-3 text-xs font-semibold text-slate-700">{stLabel}</td>
                        <td className={`px-5 py-3 text-xs font-bold ${qMeta.textClass}`}>
                          {qMeta.label} ({lead.score} pts)
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                          {lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt).toLocaleDateString('pt-BR') : '-'}
                        </td>
                        <td className="px-5 py-3 text-right font-bold tabular-nums">
                          R$ {(lead.estimatedValue || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(lead)}
                            className="text-xs font-bold text-indigo-600 hover:underline mr-3"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingLead(lead)}
                            className="text-xs font-bold text-rose-600 hover:underline"
                          >
                            Excluir
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT LEAD MODAL */}
      {showLeadModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[120] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-3xl rounded-3xl shadow-2xl overflow-hidden my-8">
            <div className="p-6 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingLead ? `Editar Contato: ${editingLead.name}` : 'Novo Contato / Lead no CRM'}
                </h2>
                <p className="text-xs text-slate-500">Defina assunto, qualificação, follow-up e histórico de interações.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowLeadModal(false)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-200/60"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitLead} className="p-6 space-y-5">
              {!editingLead && clients.length > 0 && (
                <div className="p-3.5 bg-indigo-50/60 border border-indigo-200 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-bold text-indigo-900">Vincular cliente já cadastrado (opcional):</span>
                  <select
                    value={linkedClientId}
                    onChange={(e) => handleImportClient(e.target.value)}
                    className="px-3 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-semibold outline-none max-w-xs"
                  >
                    <option value="">Novo contato (não cadastrado)</option>
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>{c.name || '(Sem nome)'} {c.phone ? `· ${c.phone}` : ''}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Nome Completo / Empresa</label>
                  <input
                    required
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Lázaro Comercial LTDA"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">WhatsApp / Telefone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Assunto (Kanban)</label>
                  <input
                    type="text"
                    list="crm-subjects-list"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Ex: Captação de Borderô, Cobrança..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  />
                  <datalist id="crm-subjects-list">
                    {PRESET_SUBJECTS.map(s => <option key={s} value={s} />)}
                  </datalist>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Etapa do Funil</label>
                  <select
                    value={stage}
                    onChange={(e) => setStage(e.target.value as CrmStage)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:border-brand-primary"
                  >
                    {STAGES.map(st => <option key={st.id} value={st.id}>{st.label}</option>)}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600 flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 text-amber-500" /> Qualificação do Cliente
                  </label>
                  <select
                    value={qualification}
                    onChange={(e) => {
                      const q = e.target.value as CrmQualification;
                      setQualification(q);
                      if (q === 'vip') setScore(95);
                      else if (q === 'quente') setScore(80);
                      else if (q === 'morno') setScore(55);
                      else setScore(25);
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:border-brand-primary"
                  >
                    <option value="frio">Frio (Inicial)</option>
                    <option value="morno">Morno (Interessado)</option>
                    <option value="quente">Quente (Pronto para operar)</option>
                    <option value="vip">VIP (Recorrente / Alto volume)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Pontuação de Qualificação ({score}/100)</label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={score}
                    onChange={(e) => setScore(Number(e.target.value))}
                    className="w-full accent-indigo-600 mt-2"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Potencial de Operação (R$)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={estimatedValue}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === '' || /^[0-9]*[.,]?[0-9]*$/.test(v)) setEstimatedValue(v);
                    }}
                    placeholder="0,00"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:border-brand-primary tabular-nums"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Origem do Contato</label>
                  <select
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:border-brand-primary"
                  >
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Indicação">Indicação</option>
                    <option value="Presencial">Presencial</option>
                    <option value="Telefone">Telefone</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Próximo Follow-up (Data)</label>
                  <input
                    type="date"
                    value={nextFollowUpAt ? nextFollowUpAt.split('T')[0] : ''}
                    onChange={(e) => setNextFollowUpAt(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:border-brand-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Objetivo do Follow-up</label>
                  <input
                    type="text"
                    value={nextFollowUpNote}
                    onChange={(e) => setNextFollowUpNote(e.target.value)}
                    placeholder="Ex: Cobrar envio dos cheques para simulação"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  />
                </div>

                <div className="md:col-span-2 space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Observações Gerais</label>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={2}
                    placeholder="Preferências de taxa, banco, histórico comercial..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary resize-none"
                  />
                </div>

                <div className="md:col-span-2 space-y-2">
                  <label className="text-xs font-bold text-slate-600">Registrar Nova Interação / Follow-up no Histórico</label>
                  <input
                    type="text"
                    value={newActivityText}
                    onChange={(e) => setNewActivityText(e.target.value)}
                    placeholder="Digite uma anotação de ligação, retorno ou negociação para adicionar ao histórico..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  />
                  {activities.length > 0 && (
                    <div className="max-h-32 overflow-y-auto space-y-1.5 pt-1">
                      {activities.map(act => (
                        <div key={act.id} className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 flex justify-between gap-2">
                          <span className="text-slate-700">{act.description}</span>
                          <span className="text-[10px] text-slate-400 whitespace-nowrap">
                            {new Date(act.createdAt).toLocaleString('pt-BR')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  {editingLead && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowLeadModal(false);
                        setDeletingLead(editingLead);
                      }}
                      className="px-4 py-2.5 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" /> Excluir Lead
                    </button>
                  )}
                  {!linkedClientId && name.trim() && (
                    <button
                      type="button"
                      onClick={handleConvertLeadToClient}
                      className="px-4 py-2.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <UserPlus className="w-4 h-4" /> Converter em Cliente
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowLeadModal(false)}
                    className="px-5 py-2.5 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-6 py-2.5 bg-brand-primary text-white rounded-xl text-xs font-bold hover:bg-indigo-600 shadow-sm disabled:opacity-60"
                  >
                    {isSaving ? 'Salvando...' : editingLead ? 'Salvar Alterações' : 'Adicionar ao Kanban'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QUICK SCHEDULE WHATSAPP MESSAGE MODAL */}
      {quickScheduleLead && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[130] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden">
            <div className="p-5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Programar Mensagem WhatsApp</h3>
                <p className="text-xs text-slate-500">{quickScheduleLead.name} · {quickScheduleLead.phone || 'Sem telefone'}</p>
              </div>
              <button
                type="button"
                onClick={() => setQuickScheduleLead(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-full"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmQuickSchedule} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600">Data e Hora do Disparo</label>
                <input
                  required
                  type="datetime-local"
                  value={schedDateTime}
                  onChange={(e) => setSchedDateTime(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:border-brand-primary"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600">Mensagem</label>
                <textarea
                  required
                  rows={4}
                  value={schedText}
                  onChange={(e) => setSchedText(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary resize-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setQuickScheduleLead(null)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" /> Programar Envio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE LEAD CONFIRMATION */}
      {deletingLead && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[135] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-slate-100 bg-rose-50 flex items-center gap-3">
              <div className="p-2.5 bg-rose-100 text-rose-600 rounded-xl">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">Excluir Contato do CRM?</h2>
                <p className="text-xs text-rose-700 font-semibold">Esta ação não pode ser desfeita.</p>
              </div>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-600">
                Deseja excluir <strong>{deletingLead.name}</strong> ({deletingLead.subject})?
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setDeletingLead(null)}
                  className="flex-1 py-2.5 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteLead(deletingLead.id);
                    setDeletingLead(null);
                  }}
                  className="flex-1 py-2.5 bg-rose-600 text-white rounded-xl text-xs font-bold hover:bg-rose-700"
                >
                  Sim, Excluir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
