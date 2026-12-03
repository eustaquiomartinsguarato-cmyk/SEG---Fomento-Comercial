/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  MessageCircle,
  Send,
  QrCode,
  RefreshCw,
  Plus,
  Edit,
  Trash2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Wifi,
  WifiOff,
  X,
  Repeat,
  Users,
  CalendarClock,
  ExternalLink,
  Copy,
  Check,
  Search,
  UserPlus,
  Phone,
  MessagesSquare
} from 'lucide-react';
import {
  Client,
  CrmLead,
  ScheduledMessage,
  ScheduledMessageCategory,
  ScheduledMessageRecurrence
} from '../types';
import { generateId } from '../lib/storage';

interface WhatsAppCrmProps {
  leads: CrmLead[];
  clients: Client[];
  messages: ScheduledMessage[];
  companyName: string;
  onSaveMessage: (msg: ScheduledMessage) => Promise<void> | void;
  onDeleteMessage: (id: string) => Promise<void> | void;
  onSaveLead: (lead: CrmLead) => Promise<void> | void;
  onOpenKanban: () => void;
  initialChatTarget?: { name: string; phone: string } | null;
  onClearInitialChatTarget?: () => void;
}

type ProviderType = 'baileys' | 'web_direct' | 'evolution' | 'wppconnect' | 'custom_webhook';

interface GatewayStatusResponse {
  provider: ProviderType;
  baseUrl: string;
  instanceName: string;
  hasApiKey: boolean;
  connected: boolean;
  phoneNumber: string;
  qrCode: string | null;
  statusMessage: string;
  lastCheckedAt: string | null;
  contactsCount?: number;
  chatsCount?: number;
  inboundCount: number;
  inboundEvents: {
    id: string;
    from: string;
    text: string;
    timestamp: string;
    provider: string;
  }[];
}

interface WaContactItem {
  jid: string;
  phone: string;
  name: string;
  notify?: string;
  updatedAt: number;
}

interface WaChatItem {
  jid: string;
  phone: string;
  name: string;
  lastMessage: string;
  lastTimestamp: number;
  unreadCount: number;
}

interface WaChatMessageItem {
  id: string;
  jid: string;
  fromMe: boolean;
  text: string;
  timestamp: number;
  pushName?: string;
}

interface ActiveConversation {
  jid: string;
  phone: string;
  name: string;
  source: 'whatsapp' | 'lead' | 'client' | 'manual';
  leadId?: string;
}

const CATEGORY_LABELS: Record<ScheduledMessageCategory, string> = {
  follow_up: 'Follow-up Comercial',
  cobranca: 'Cobrança / Vencimento',
  boas_vindas: 'Boas-vindas / Captação',
  lembrete: 'Lembrete de Operação',
  outro: 'Outro',
};

const RECURRENCE_LABELS: Record<ScheduledMessageRecurrence, string> = {
  once: 'Envio Único',
  daily: 'Diária',
  weekly: 'Semanal',
  monthly: 'Mensal',
};

const QUICK_TEMPLATES: { label: string; category: ScheduledMessageCategory; text: string }[] = [
  {
    label: 'Captação / Taxa',
    category: 'boas_vindas',
    text: 'Olá {nome}! Aqui é da {empresa}. Estamos com condições especiais para desconto de cheques e borderôs nesta semana. Podemos simular uma operação para você?',
  },
  {
    label: 'Follow-up Proposta',
    category: 'follow_up',
    text: 'Olá {nome}, tudo bem? Passando para retomar nossa conversa sobre sua operação na {empresa}. Conseguiu avaliar nossa taxa?',
  },
  {
    label: 'Lembrete de Vencimento',
    category: 'cobranca',
    text: 'Olá {nome}, lembrete cordial da {empresa} sobre seu compromisso com vencimento próximo. Qualquer dúvida estamos à disposição!',
  },
];

const normalizeBrDigits = (rawPhone: string): string => {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
};

export const getNextMessageDate = (
  dateStr: string,
  recurrence: ScheduledMessageRecurrence
): string => {
  const base = new Date(dateStr || new Date().toISOString());
  if (isNaN(base.getTime())) return new Date().toISOString().slice(0, 16);
  if (recurrence === 'daily') base.setDate(base.getDate() + 1);
  else if (recurrence === 'weekly') base.setDate(base.getDate() + 7);
  else if (recurrence === 'monthly') base.setMonth(base.getMonth() + 1);
  const yyyy = base.getFullYear();
  const mm = String(base.getMonth() + 1).padStart(2, '0');
  const dd = String(base.getDate()).padStart(2, '0');
  const hh = String(base.getHours()).padStart(2, '0');
  const min = String(base.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
};

const getDefaultDateTimeLocal = () => {
  const now = new Date();
  now.setMinutes(now.getMinutes() + 15);
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
};

export const WhatsAppCrm: React.FC<WhatsAppCrmProps> = ({
  leads,
  clients,
  messages,
  companyName,
  onSaveMessage,
  onDeleteMessage,
  onSaveLead,
  onOpenKanban,
  initialChatTarget,
  onClearInitialChatTarget,
}) => {
  const [subTab, setSubTab] = useState<'chat' | 'scheduled' | 'connection' | 'followups'>('chat');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'sent' | 'failed'>('all');

  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatusResponse | null>(null);
  const [providerInput, setProviderInput] = useState<ProviderType>('baileys');
  const [baseUrlInput, setBaseUrlInput] = useState('');
  const [instanceInput, setInstanceInput] = useState('seg-factoring');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [loadingGateway, setLoadingGateway] = useState(false);
  const initializedGatewayRef = useRef(false);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string; url?: string } | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Chat & Contacts live inbox state
  const [waChats, setWaChats] = useState<WaChatItem[]>([]);
  const [waContacts, setWaContacts] = useState<WaContactItem[]>([]);
  const [chatDirectoryTab, setChatDirectoryTab] = useState<'chats' | 'wa_contacts' | 'crm_clients'>('chats');
  const [chatSearch, setChatSearch] = useState('');
  const [activeConversation, setActiveConversation] = useState<ActiveConversation | null>(null);
  const [threadMessages, setThreadMessages] = useState<WaChatMessageItem[]>([]);
  const [composerText, setComposerText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [newChatName, setNewChatName] = useState('');
  const [newChatPhone, setNewChatPhone] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Test send state
  const [testPhone, setTestPhone] = useState('');
  const [testText, setTestText] = useState('Olá! Mensagem de teste enviada pelo CRM S.E.G.');
  const [sendingId, setSendingId] = useState<string | null>(null);

  // Add/Edit scheduled message modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMsg, setEditingMsg] = useState<ScheduledMessage | null>(null);
  const [sourceType, setSourceType] = useState<'lead' | 'client' | 'manual'>('lead');
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState<ScheduledMessageCategory>('follow_up');
  const [recurrence, setRecurrence] = useState<ScheduledMessageRecurrence>('once');
  const [scheduledFor, setScheduledFor] = useState(getDefaultDateTimeLocal());
  const [messageText, setMessageText] = useState('');

  // Delete confirmation modal
  const [confirmDelete, setConfirmDelete] = useState<ScheduledMessage | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/status');
      if (!res.ok) return;
      const data = (await res.json()) as GatewayStatusResponse;
      setGatewayStatus(data);
      if (!initializedGatewayRef.current) {
        initializedGatewayRef.current = true;
        setProviderInput(data.provider);
        setBaseUrlInput(data.baseUrl || '');
        setInstanceInput(data.instanceName || 'seg-factoring');
      }
    } catch {
      // Server may still be starting
    }
  }, []);

  const fetchChatsAndContacts = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/chats');
      if (!res.ok) return;
      const data = (await res.json()) as { chats?: WaChatItem[]; contacts?: WaContactItem[] };
      if (Array.isArray(data.chats)) setWaChats(data.chats);
      if (Array.isArray(data.contacts)) setWaContacts(data.contacts);
    } catch {
      // Ignore transient errors
    }
  }, []);

  const fetchThread = useCallback(async (jid: string) => {
    if (!jid) return;
    try {
      const res = await fetch(`/api/whatsapp/messages/${encodeURIComponent(jid)}`);
      if (!res.ok) return;
      const data = (await res.json()) as { messages?: WaChatMessageItem[] };
      if (Array.isArray(data.messages)) {
        setThreadMessages(data.messages);
      }
    } catch {
      // Ignore transient errors
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    fetchChatsAndContacts();
  }, [fetchStatus, fetchChatsAndContacts]);

  useEffect(() => {
    if (initialChatTarget && initialChatTarget.phone) {
      const digits = normalizeBrDigits(initialChatTarget.phone);
      const jid = digits ? `${digits}@s.whatsapp.net` : '';
      if (jid) {
        setSubTab('chat');
        setActiveConversation({
          jid,
          phone: digits,
          name: initialChatTarget.name || digits,
          source: 'lead',
        });
        fetchThread(jid);
      }
      onClearInitialChatTarget?.();
    }
  }, [initialChatTarget, onClearInitialChatTarget, fetchThread]);

  // Poll QR / connection status while pairing
  useEffect(() => {
    if (subTab === 'connection' && gatewayStatus && !gatewayStatus.connected && gatewayStatus.provider !== 'web_direct') {
      const timer = setInterval(fetchStatus, 3000);
      return () => clearInterval(timer);
    }
  }, [subTab, gatewayStatus?.connected, gatewayStatus?.provider, fetchStatus]);

  // Poll chats & active thread when on Conversas tab
  useEffect(() => {
    if (subTab !== 'chat') return;
    const timer = setInterval(() => {
      fetchChatsAndContacts();
      fetchStatus();
      if (activeConversation?.jid) {
        fetchThread(activeConversation.jid);
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [subTab, activeConversation?.jid, fetchChatsAndContacts, fetchStatus, fetchThread]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threadMessages.length, activeConversation?.jid]);

  const interpolateMessage = useCallback(
    (raw: string, name: string) => {
      return raw
        .replace(/\{nome\}/gi, name.trim() || 'Cliente')
        .replace(/\{empresa\}/gi, companyName || 'S.E.G');
    },
    [companyName]
  );

  // Merge Baileys chats with matching CRM lead info
  const leadByPhone = useMemo(() => {
    const map = new Map<string, CrmLead>();
    for (const l of leads) {
      const norm = normalizeBrDigits(l.phone);
      if (norm) map.set(norm, l);
    }
    return map;
  }, [leads]);

  const filteredWaChats = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return waChats.filter(c => {
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q) || c.lastMessage.toLowerCase().includes(q);
    });
  }, [waChats, chatSearch]);

  const filteredWaContacts = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return waContacts.filter(c => {
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q);
    });
  }, [waContacts, chatSearch]);

  const crmAndClientContacts = useMemo(() => {
    const items: { id: string; name: string; phone: string; kind: 'Lead CRM' | 'Cliente'; leadId?: string; sub?: string }[] = [];
    const seen = new Set<string>();
    for (const l of leads) {
      const norm = normalizeBrDigits(l.phone);
      if (!norm) continue;
      seen.add(norm);
      items.push({ id: `lead-${l.id}`, name: l.name, phone: norm, kind: 'Lead CRM', leadId: l.id, sub: l.subject });
    }
    for (const c of clients) {
      const norm = normalizeBrDigits(c.phone);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      items.push({ id: `client-${c.id}`, name: c.name, phone: norm, kind: 'Cliente', sub: c.code ? `Cód ${c.code}` : undefined });
    }
    const q = chatSearch.trim().toLowerCase();
    return items.filter(i => !q || i.name.toLowerCase().includes(q) || i.phone.includes(q));
  }, [leads, clients, chatSearch]);

  const selectConversation = (conv: ActiveConversation) => {
    setActiveConversation(conv);
    setThreadMessages([]);
    fetchThread(conv.jid);
  };

  const handleSendChatMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeConversation || !composerText.trim() || sendingChat) return;
    const textToSend = composerText.trim();
    setSendingChat(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jid: activeConversation.jid,
          phone: activeConversation.phone,
          recipientName: activeConversation.name,
          message: textToSend,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.error || 'Não foi possível enviar a mensagem.' });
        return;
      }

      if (data.mode === 'whatsapp_web' && data.fallbackWebUrl) {
        window.open(data.fallbackWebUrl, '_blank', 'noopener,noreferrer');
        setFeedback({
          type: 'success',
          text: `Conversa aberta no WhatsApp Web para ${activeConversation.name}.`,
          url: data.fallbackWebUrl,
        });
      }

      setComposerText('');
      const effectiveJid = data.targetJid || activeConversation.jid;
      if (effectiveJid !== activeConversation.jid) {
        setActiveConversation(prev => (prev ? { ...prev, jid: effectiveJid } : prev));
      }
      await fetchThread(effectiveJid);
      await fetchChatsAndContacts();
    } finally {
      setSendingChat(false);
    }
  };

  const handleStartNewChat = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = normalizeBrDigits(newChatPhone);
    if (!digits || digits.length < 10) {
      setFeedback({ type: 'error', text: 'Digite um DDD + número válido (ex: 62999999999).' });
      return;
    }
    const jid = `${digits}@s.whatsapp.net`;
    selectConversation({
      jid,
      phone: digits,
      name: newChatName.trim() || digits,
      source: 'manual',
    });
    setShowNewChatModal(false);
    setNewChatName('');
    setNewChatPhone('');
  };

  const handleSaveContactToKanban = async (conv: ActiveConversation) => {
    const existing = leadByPhone.get(normalizeBrDigits(conv.phone));
    if (existing) {
      onOpenKanban();
      return;
    }
    const newLead: CrmLead = {
      id: generateId(),
      name: conv.name || conv.phone,
      phone: conv.phone,
      subject: 'Contato WhatsApp',
      stage: 'novo_contato',
      qualification: 'morno',
      score: 50,
      estimatedValue: 0,
      origin: 'WhatsApp Baileys',
      notes: `Contato adicionado diretamente da conversa do WhatsApp (${conv.phone}).`,
      activities: [
        {
          id: generateId(),
          type: 'whatsapp',
          description: 'Importado da caixa de entrada do WhatsApp para o CRM.',
          createdAt: new Date().toISOString(),
        },
      ],
      createdAt: new Date().toISOString(),
    };
    await onSaveLead(newLead);
    setFeedback({ type: 'success', text: `${newLead.name} adicionado ao Kanban CRM (Novo Contato)!` });
  };

  const openScheduleForContact = (nameValue: string, phoneValue: string) => {
    setEditingMsg(null);
    setSourceType('manual');
    setSelectedLeadId('');
    setSelectedClientId('');
    setRecipientName(nameValue);
    setPhone(phoneValue);
    setCategory('follow_up');
    setRecurrence('once');
    setScheduledFor(getDefaultDateTimeLocal());
    setMessageText(QUICK_TEMPLATES[1].text);
    setIsModalOpen(true);
  };

  const openNewMessageModal = () => {
    setEditingMsg(null);
    setSourceType(leads.length > 0 ? 'lead' : clients.length > 0 ? 'client' : 'manual');
    const firstLead = leads[0];
    if (firstLead) {
      setSelectedLeadId(firstLead.id);
      setRecipientName(firstLead.name);
      setPhone(firstLead.phone);
    } else {
      setSelectedLeadId('');
      setRecipientName('');
      setPhone('');
    }
    setSelectedClientId('');
    setCategory('follow_up');
    setRecurrence('once');
    setScheduledFor(getDefaultDateTimeLocal());
    setMessageText(QUICK_TEMPLATES[0].text);
    setIsModalOpen(true);
  };

  const openEditMessageModal = (msg: ScheduledMessage) => {
    setEditingMsg(msg);
    setSourceType(msg.leadId ? 'lead' : msg.clientId ? 'client' : 'manual');
    setSelectedLeadId(msg.leadId || '');
    setSelectedClientId(msg.clientId || '');
    setRecipientName(msg.recipientName);
    setPhone(msg.phone);
    setCategory(msg.category);
    setRecurrence(msg.recurrence);
    setScheduledFor(msg.scheduledFor ? msg.scheduledFor.slice(0, 16) : getDefaultDateTimeLocal());
    setMessageText(msg.message);
    setIsModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientName.trim() || !phone.trim() || !messageText.trim()) {
      setFeedback({ type: 'error', text: 'Preencha nome do destinatário, telefone e mensagem.' });
      return;
    }
    const payload: ScheduledMessage = {
      id: editingMsg?.id || generateId(),
      leadId: sourceType === 'lead' && selectedLeadId ? selectedLeadId : undefined,
      clientId: sourceType === 'client' && selectedClientId ? selectedClientId : undefined,
      recipientName: recipientName.trim(),
      phone: phone.trim(),
      message: messageText.trim(),
      category,
      scheduledFor,
      recurrence,
      status: editingMsg?.status === 'sent' ? 'pending' : editingMsg?.status || 'pending',
      createdAt: editingMsg?.createdAt || new Date().toISOString(),
    };
    await onSaveMessage(payload);
    setIsModalOpen(false);
    setFeedback({ type: 'success', text: 'Agendamento salvo com sucesso.' });
  };

  const dispatchMessage = async (msg: ScheduledMessage) => {
    setSendingId(msg.id);
    setFeedback(null);
    try {
      const finalBody = interpolateMessage(msg.message, msg.recipientName);
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: msg.phone, recipientName: msg.recipientName, message: finalBody }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        await onSaveMessage({
          ...msg,
          status: 'failed',
          errorMessage: data?.error || 'Falha no envio',
        });
        setFeedback({ type: 'error', text: data?.error || 'Não foi possível enviar a mensagem.' });
        return;
      }

      if (data.mode === 'whatsapp_web' && data.fallbackWebUrl) {
        const popup = window.open(data.fallbackWebUrl, '_blank', 'noopener,noreferrer');
        setFeedback({
          type: 'success',
          text: popup
            ? `Conversa pronta aberta no WhatsApp Web para ${msg.recipientName}.`
            : `Clique no link ao lado para abrir o WhatsApp de ${msg.recipientName}:`,
          url: data.fallbackWebUrl,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Mensagem enviada via WhatsApp para ${msg.recipientName}!`,
        });
      }

      await onSaveMessage({
        ...msg,
        status: 'sent',
        sentAt: new Date().toISOString(),
        dispatchMode: data.mode,
        errorMessage: undefined,
      });

      if (msg.recurrence !== 'once') {
        const nextDate = getNextMessageDate(msg.scheduledFor, msg.recurrence);
        await onSaveMessage({
          ...msg,
          id: generateId(),
          scheduledFor: nextDate,
          status: 'pending',
          sentAt: undefined,
          dispatchMode: undefined,
          errorMessage: undefined,
          createdAt: new Date().toISOString(),
        });
      }
      fetchChatsAndContacts();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro de comunicação com o servidor.' });
    } finally {
      setSendingId(null);
    }
  };

  const handleSaveGatewayConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingGateway(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/whatsapp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: providerInput,
          baseUrl: baseUrlInput,
          instanceName: instanceInput,
          apiKey: apiKeyInput,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.error || 'Erro ao salvar configuração.' });
        return;
      }
      setGatewayStatus(data);
      setApiKeyInput('');
      setFeedback({ type: 'success', text: data.statusMessage || 'Configuração salva no servidor.' });
    } finally {
      setLoadingGateway(false);
    }
  };

  const handleConnectGateway = async () => {
    setLoadingGateway(true);
    setFeedback(null);
    try {
      if (providerInput === 'baileys' && gatewayStatus?.provider !== 'baileys') {
        await fetch('/api/whatsapp/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'baileys',
            instanceName: instanceInput,
          }),
        });
      }
      const res = await fetch('/api/whatsapp/connect', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.error || 'Não foi possível gerar o QR Code.' });
        return;
      }
      setGatewayStatus(data);
      setFeedback({ type: 'success', text: data.statusMessage || 'Solicitação de conexão enviada.' });
    } finally {
      setLoadingGateway(false);
    }
  };

  const handleDisconnectGateway = async () => {
    setLoadingGateway(true);
    try {
      const res = await fetch('/api/whatsapp/disconnect', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as GatewayStatusResponse;
      setGatewayStatus(data);
      setWaChats([]);
      setWaContacts([]);
      setActiveConversation(null);
      setThreadMessages([]);
      setFeedback({ type: 'success', text: 'Sessão desconectada.' });
    } finally {
      setLoadingGateway(false);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhone.trim() || !testText.trim()) return;
    setLoadingGateway(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: testPhone, message: testText }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        setFeedback({ type: 'error', text: data?.error || 'Falha no envio de teste.' });
        return;
      }
      if (data.mode === 'whatsapp_web' && data.fallbackWebUrl) {
        window.open(data.fallbackWebUrl, '_blank', 'noopener,noreferrer');
        setFeedback({
          type: 'success',
          text: 'Link de teste gerado para WhatsApp Web.',
          url: data.fallbackWebUrl,
        });
      } else {
        setFeedback({ type: 'success', text: 'Mensagem de teste disparada com sucesso!' });
        fetchChatsAndContacts();
      }
    } finally {
      setLoadingGateway(false);
    }
  };

  const filteredMessages = useMemo(() => {
    return messages
      .filter(m => statusFilter === 'all' || m.status === statusFilter)
      .sort((a, b) => (a.scheduledFor || '').localeCompare(b.scheduledFor || ''));
  }, [messages, statusFilter]);

  const followUpLeads = useMemo(() => {
    return leads
      .filter(l => l.stage !== 'fechado' && l.stage !== 'perdido' && l.nextFollowUpAt)
      .sort((a, b) => (a.nextFollowUpAt || '').localeCompare(b.nextFollowUpAt || ''));
  }, [leads]);

  const totalUnreadChats = useMemo(
    () => waChats.reduce((acc, c) => acc + (c.unreadCount || 0), 0),
    [waChats]
  );

  const stats = useMemo(() => {
    const nowMs = Date.now();
    const pending = messages.filter(m => m.status === 'pending').length;
    const dueNow = messages.filter(
      m => m.status === 'pending' && m.scheduledFor && new Date(m.scheduledFor).getTime() <= nowMs
    ).length;
    const sent = messages.filter(m => m.status === 'sent').length;
    return { pending, dueNow, sent, followUps: followUpLeads.length };
  }, [messages, followUpLeads]);

  const webhookUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/whatsapp/webhook` : '/api/whatsapp/webhook';

  const handleCopyWebhook = () => {
    navigator.clipboard?.writeText(webhookUrl);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  const handleQuickFollowUpWhatsApp = async (lead: CrmLead) => {
    const text = `Olá ${lead.name}! Aqui é da ${companyName}. Retomando seu contato sobre ${lead.subject || 'nossa proposta'}. Podemos conversar agora?`;
    const res = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: lead.phone, recipientName: lead.name, message: text }),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (res.ok) {
      if (data.mode === 'whatsapp_web' && data.fallbackWebUrl) {
        window.open(data.fallbackWebUrl, '_blank', 'noopener,noreferrer');
      }
      await onSaveLead({
        ...lead,
        activities: [
          {
            id: generateId(),
            type: 'whatsapp',
            description: `Follow-up enviado via ${data.mode === 'api' ? 'Baileys / API WhatsApp' : 'WhatsApp Web'}`,
            createdAt: new Date().toISOString(),
          },
          ...(lead.activities || []),
        ],
      });
      setFeedback({ type: 'success', text: `Follow-up enviado para ${lead.name}.`, url: data.fallbackWebUrl });
      fetchChatsAndContacts();
    } else {
      setFeedback({ type: 'error', text: data?.error || 'Erro ao iniciar WhatsApp.' });
    }
  };

  const handleCompleteFollowUp = async (lead: CrmLead) => {
    await onSaveLead({
      ...lead,
      nextFollowUpAt: '',
      nextFollowUpNote: '',
      activities: [
        {
          id: generateId(),
          type: 'follow_up',
          description: 'Follow-up marcado como concluído',
          createdAt: new Date().toISOString(),
        },
        ...(lead.activities || []),
      ],
    });
    setFeedback({ type: 'success', text: `Follow-up de ${lead.name} concluído.` });
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">WhatsApp & Atendimento CRM</h1>
          <p className="text-slate-500 text-sm">
            Converse ao vivo com contatos do WhatsApp e clientes, gerencie agendamentos e acompanhe follow-ups.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('connection')}
            className="px-4 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-2"
          >
            <QrCode className="w-4 h-4 text-emerald-600" />
            {gatewayStatus?.connected ? 'WhatsApp Conectado' : 'Gerar QR Code'}
          </button>
          <button
            type="button"
            onClick={onOpenKanban}
            className="px-4 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors"
          >
            Ver Kanban CRM
          </button>
          <button
            type="button"
            onClick={openNewMessageModal}
            className="px-4 py-2.5 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700 transition-colors flex items-center gap-2 shadow-sm"
          >
            <Plus className="w-4 h-4" /> Programar Mensagem
          </button>
        </div>
      </header>

      {/* Connection Status Strip + KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setSubTab('connection')}
          className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-3 text-left hover:border-emerald-300 transition-colors"
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Status WhatsApp</p>
            <p className="text-sm font-extrabold text-slate-900 mt-1">
              {gatewayStatus?.provider === 'web_direct'
                ? 'WhatsApp Web Direto'
                : gatewayStatus?.connected
                ? gatewayStatus.phoneNumber
                  ? `Baileys (+${gatewayStatus.phoneNumber})`
                  : 'Conectado e Ativo'
                : 'Desconectado — Clique aqui'}
            </p>
          </div>
          <div className={`p-2.5 rounded-xl ${
            gatewayStatus?.connected
              ? 'bg-emerald-50 text-emerald-600'
              : gatewayStatus?.provider === 'web_direct'
              ? 'bg-indigo-50 text-indigo-600'
              : 'bg-amber-50 text-amber-600'
          }`}>
            {gatewayStatus?.connected ? <Wifi className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('chat')}
          className="bg-white rounded-xl border border-slate-200 p-4 text-left hover:border-emerald-300 transition-colors"
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Contatos & Conversas</p>
          <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {waChats.length} <span className="text-xs font-semibold text-slate-500">conversas / {waContacts.length} contatos</span>
          </p>
          <p className="text-xs text-emerald-600 font-semibold mt-0.5 tabular-nums">
            {totalUnreadChats > 0 ? `${totalUnreadChats} não lida(s)` : 'Abrir caixa de atendimento'}
          </p>
        </button>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Agendadas Pendentes</p>
          <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">{stats.pending}</p>
          <p className="text-xs text-amber-600 font-semibold mt-0.5 tabular-nums">
            {stats.dueNow > 0 ? `${stats.dueNow} pronta(s) para envio` : `${stats.sent} já enviada(s)`}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Fila de Follow-ups</p>
          <p className="text-xl font-extrabold text-indigo-600 mt-1 tabular-nums">{stats.followUps}</p>
          <p className="text-xs text-slate-500 mt-0.5">Leads com retorno agendado</p>
        </div>
      </div>

      {feedback && (
        <div className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 text-sm ${
          feedback.type === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}>
          <div className="flex items-center gap-2 font-medium">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
            {feedback.url && (
              <a
                href={feedback.url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-bold inline-flex items-center gap-1 ml-1"
              >
                Abrir WhatsApp <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('chat')}
          className={`px-4 py-2 rounded-xl text-sm font-bold transition-colors flex items-center gap-2 ${
            subTab === 'chat'
              ? 'bg-brand-dark text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <MessagesSquare className="w-4 h-4" /> Conversas & Contatos
          {totalUnreadChats > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-black bg-emerald-500 text-white rounded-full tabular-nums">
              {totalUnreadChats}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('scheduled')}
          className={`px-4 py-2 rounded-xl text-sm font-bold transition-colors flex items-center gap-2 ${
            subTab === 'scheduled'
              ? 'bg-brand-dark text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <CalendarClock className="w-4 h-4" /> Mensagens Programadas
        </button>
        <button
          type="button"
          onClick={() => setSubTab('followups')}
          className={`px-4 py-2 rounded-xl text-sm font-bold transition-colors flex items-center gap-2 ${
            subTab === 'followups'
              ? 'bg-brand-dark text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Users className="w-4 h-4" /> Fila de Follow-ups ({stats.followUps})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('connection')}
          className={`px-4 py-2 rounded-xl text-sm font-bold transition-colors flex items-center gap-2 ${
            subTab === 'connection'
              ? 'bg-brand-dark text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <QrCode className="w-4 h-4" /> Conexão / QR Code
        </button>
      </div>

      {/* TAB 0: LIVE CONVERSATIONS & CONTACTS INBOX */}
      {subTab === 'chat' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm grid grid-cols-1 lg:grid-cols-12 min-h-[600px]">
          {/* Left Pane: Contacts & Conversations Directory */}
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col max-h-[640px]">
            <div className="p-4 border-b border-slate-100 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Diretório de Atendimento
                </span>
                <button
                  type="button"
                  onClick={() => setShowNewChatModal(true)}
                  className="px-2.5 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Novo Chat
                </button>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={chatSearch}
                  onChange={e => setChatSearch(e.target.value)}
                  placeholder="Buscar contato ou número..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-brand-primary"
                />
              </div>

              <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setChatDirectoryTab('chats')}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                    chatDirectoryTab === 'chats' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Conversas ({waChats.length})
                </button>
                <button
                  type="button"
                  onClick={() => setChatDirectoryTab('wa_contacts')}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                    chatDirectoryTab === 'wa_contacts' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Agenda ({waContacts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setChatDirectoryTab('crm_clients')}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                    chatDirectoryTab === 'crm_clients' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  CRM ({crmAndClientContacts.length})
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {chatDirectoryTab === 'chats' && (
                filteredWaChats.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 space-y-2">
                    <p className="font-semibold text-slate-700">Nenhuma conversa sincronizada ainda.</p>
                    <p>
                      Envie ou receba uma mensagem pelo WhatsApp conectado, clique em <strong>Novo Chat</strong> ou acesse a aba <strong>Agenda / CRM</strong> acima para iniciar uma conversa.
                    </p>
                  </div>
                ) : (
                  filteredWaChats.map(chat => {
                    const isSelected = activeConversation?.jid === chat.jid;
                    return (
                      <button
                        key={chat.jid}
                        type="button"
                        onClick={() =>
                          selectConversation({
                            jid: chat.jid,
                            phone: chat.phone,
                            name: chat.name || chat.phone,
                            source: 'whatsapp',
                            leadId: leadByPhone.get(normalizeBrDigits(chat.phone))?.id,
                          })
                        }
                        className={`w-full p-3.5 text-left flex items-start gap-3 transition-colors ${
                          isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-full bg-slate-800 text-white font-bold text-sm flex items-center justify-center shrink-0">
                          {(chat.name || chat.phone || '?')[0]?.toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold text-slate-900 truncate">{chat.name || chat.phone}</p>
                            {chat.lastTimestamp > 0 && (
                              <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                                {new Date(chat.lastTimestamp).toLocaleTimeString('pt-BR', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <p className="text-xs text-slate-500 truncate">
                              {chat.lastMessage || chat.phone}
                            </p>
                            {chat.unreadCount > 0 && (
                              <span className="px-1.5 py-0.5 bg-emerald-600 text-white text-[10px] font-black rounded-full shrink-0 tabular-nums">
                                {chat.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )
              )}

              {chatDirectoryTab === 'wa_contacts' && (
                filteredWaContacts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 space-y-2">
                    <p className="font-semibold text-slate-700">Agenda WhatsApp aguardando sincronização.</p>
                    <p>
                      Ao escanear o QR Code ou receber/enviar mensagens, seus contatos aparecem automaticamente aqui. Use a aba <strong>CRM</strong> ou <strong>Novo Chat</strong> a qualquer momento.
                    </p>
                  </div>
                ) : (
                  filteredWaContacts.map(contact => (
                    <button
                      key={contact.jid}
                      type="button"
                      onClick={() =>
                        selectConversation({
                          jid: contact.jid,
                          phone: contact.phone,
                          name: contact.name || contact.phone,
                          source: 'whatsapp',
                          leadId: leadByPhone.get(normalizeBrDigits(contact.phone))?.id,
                        })
                      }
                      className={`w-full p-3.5 text-left flex items-center gap-3 transition-colors ${
                        activeConversation?.jid === contact.jid ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                        {(contact.name || contact.phone || '?')[0]?.toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-slate-900 truncate">{contact.name || contact.phone}</p>
                        <p className="text-xs text-slate-500 font-mono truncate">+{contact.phone}</p>
                      </div>
                    </button>
                  ))
                )
              )}

              {chatDirectoryTab === 'crm_clients' && (
                crmAndClientContacts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Nenhum Lead do CRM ou Cliente com telefone cadastrado.
                  </div>
                ) : (
                  crmAndClientContacts.map(item => {
                    const jid = `${item.phone}@s.whatsapp.net`;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          selectConversation({
                            jid,
                            phone: item.phone,
                            name: item.name,
                            source: item.leadId ? 'lead' : 'client',
                            leadId: item.leadId,
                          })
                        }
                        className={`w-full p-3.5 text-left flex items-center gap-3 transition-colors ${
                          activeConversation?.phone === item.phone ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-full bg-indigo-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {(item.name || '?')[0]?.toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold text-slate-900 truncate">{item.name}</p>
                            <span className="text-[10px] font-bold text-indigo-600 shrink-0">{item.kind}</span>
                          </div>
                          <p className="text-xs text-slate-500 truncate">
                            +{item.phone} {item.sub ? `· ${item.sub}` : ''}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )
              )}
            </div>
          </div>

          {/* Right Pane: Active Chat Window */}
          <div className="lg:col-span-8 flex flex-col bg-slate-50/60 max-h-[640px]">
            {activeConversation ? (
              <>
                {/* Chat Header */}
                <div className="p-4 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-emerald-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
                      {(activeConversation.name || '?')[0]?.toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 truncate">{activeConversation.name}</h3>
                      <p className="text-xs text-slate-500 font-mono flex items-center gap-1">
                        <Phone className="w-3 h-3" /> +{activeConversation.phone}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!leadByPhone.has(normalizeBrDigits(activeConversation.phone)) && (
                      <button
                        type="button"
                        onClick={() => handleSaveContactToKanban(activeConversation)}
                        className="px-3 py-1.5 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-lg text-xs font-bold hover:bg-indigo-100 inline-flex items-center gap-1.5"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Salvar no Kanban CRM
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openScheduleForContact(activeConversation.name, activeConversation.phone)}
                      className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-lg text-xs font-bold hover:bg-slate-50 inline-flex items-center gap-1.5"
                    >
                      <CalendarClock className="w-3.5 h-3.5" /> Programar
                    </button>
                  </div>
                </div>

                {/* Chat Messages Scroll */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {!gatewayStatus?.connected && gatewayStatus?.provider === 'baileys' && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800 flex items-center justify-between gap-2">
                      <span>WhatsApp desconectado no momento. Conecte via QR Code para enviar e receber mensagens aqui.</span>
                      <button
                        type="button"
                        onClick={() => setSubTab('connection')}
                        className="px-2.5 py-1 bg-amber-600 text-white rounded-lg font-bold shrink-0"
                      >
                        Conectar
                      </button>
                    </div>
                  )}

                  {threadMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center py-16 text-slate-400">
                      <MessageCircle className="w-10 h-10 mb-2 opacity-40" />
                      <p className="text-sm font-semibold text-slate-600">Nenhuma mensagem registrada nesta conversa ainda</p>
                      <p className="text-xs mt-1">Digite abaixo para iniciar o atendimento com {activeConversation.name}.</p>
                    </div>
                  ) : (
                    threadMessages.map(msg => (
                      <div
                        key={msg.id}
                        className={`flex ${msg.fromMe ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-4 py-2.5 shadow-sm text-sm ${
                            msg.fromMe
                              ? 'bg-emerald-600 text-white rounded-br-sm'
                              : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                          <p
                            className={`text-[10px] mt-1 text-right tabular-nums ${
                              msg.fromMe ? 'text-emerald-100' : 'text-slate-400'
                            }`}
                          >
                            {new Date(msg.timestamp).toLocaleString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Quick Templates + Composer */}
                <div className="p-3 bg-white border-t border-slate-200 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_TEMPLATES.map(tpl => (
                      <button
                        key={tpl.label}
                        type="button"
                        onClick={() => setComposerText(interpolateMessage(tpl.text, activeConversation.name))}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                  <form onSubmit={handleSendChatMessage} className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={composerText}
                      onChange={e => setComposerText(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendChatMessage();
                        }
                      }}
                      placeholder={`Escreva uma mensagem para ${activeConversation.name}... (Enter para enviar)`}
                      className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-emerald-500 resize-none"
                    />
                    <button
                      type="submit"
                      disabled={sendingChat || !composerText.trim()}
                      className="px-4 py-3 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-2 shrink-0"
                    >
                      <Send className="w-4 h-4" />
                      {sendingChat ? 'Enviando...' : 'Enviar'}
                    </button>
                  </form>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-3">
                <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <MessagesSquare className="w-8 h-8" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Selecione um contato para conversar</h3>
                <p className="text-xs text-slate-500 max-w-sm leading-relaxed">
                  Escolha uma conversa sincronizada do WhatsApp à esquerda, acesse a aba <strong>Agenda</strong> ou <strong>CRM</strong>, ou clique em <strong>Novo Chat</strong> para iniciar um atendimento imediato.
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewChatModal(true)}
                  className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Iniciar Novo Chat
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 1: SCHEDULED MESSAGES */}
      {subTab === 'scheduled' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'pending', label: 'Pendentes' },
                  { id: 'sent', label: 'Enviadas' },
                  { id: 'failed', label: 'Com Falha' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    statusFilter === opt.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              {gatewayStatus?.connected && gatewayStatus.provider !== 'web_direct'
                ? 'Disparo automático ativo enquanto o painel estiver aberto.'
                : 'No modo WhatsApp Web Direto, clique em "Enviar Agora" para abrir a mensagem pronta.'}
            </p>
          </div>

          {filteredMessages.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-200 py-16 text-center">
              <MessageCircle className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800">Nenhuma mensagem programada</h3>
              <p className="text-sm text-slate-500 mt-1">
                Agende lembretes de vencimento, cobranças ou follow-ups comerciais para seus contatos.
              </p>
              <button
                type="button"
                onClick={openNewMessageModal}
                className="mt-4 px-4 py-2 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700 inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" /> Criar Agendamento
              </button>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-3.5">Destinatário</th>
                      <th className="px-5 py-3.5">Mensagem</th>
                      <th className="px-5 py-3.5">Agendamento</th>
                      <th className="px-5 py-3.5">Status</th>
                      <th className="px-5 py-3.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMessages.map(msg => {
                      const isDue =
                        msg.status === 'pending' &&
                        msg.scheduledFor &&
                        new Date(msg.scheduledFor).getTime() <= Date.now();
                      return (
                        <tr key={msg.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="px-5 py-4 align-top">
                            <p className="font-bold text-slate-900">{msg.recipientName}</p>
                            <p className="text-xs text-slate-500 font-mono">{msg.phone}</p>
                            <p className="text-[11px] text-indigo-600 font-semibold mt-0.5">
                              {CATEGORY_LABELS[msg.category]}
                            </p>
                          </td>
                          <td className="px-5 py-4 align-top max-w-md">
                            <p className="text-xs text-slate-700 whitespace-pre-line line-clamp-3">
                              {interpolateMessage(msg.message, msg.recipientName)}
                            </p>
                            {msg.recurrence !== 'once' && (
                              <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                                <Repeat className="w-3 h-3" /> {RECURRENCE_LABELS[msg.recurrence]}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-4 align-top whitespace-nowrap">
                            <p className="text-xs font-bold text-slate-800 tabular-nums">
                              {msg.scheduledFor
                                ? new Date(msg.scheduledFor).toLocaleString('pt-BR', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    year: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : '-'}
                            </p>
                            {isDue && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 mt-1 animate-pulse">
                                <Clock className="w-3 h-3" /> Pronta para envio
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-4 align-top">
                            <span
                              className={`text-xs font-bold ${
                                msg.status === 'sent'
                                  ? 'text-emerald-600'
                                  : msg.status === 'failed'
                                  ? 'text-rose-600'
                                  : 'text-amber-700'
                              }`}
                            >
                              {msg.status === 'sent'
                                ? 'Enviada'
                                : msg.status === 'failed'
                                ? 'Falhou'
                                : 'Pendente'}
                            </span>
                            {msg.errorMessage && (
                              <p className="text-[11px] text-rose-600 mt-0.5">{msg.errorMessage}</p>
                            )}
                          </td>
                          <td className="px-5 py-4 align-top text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={sendingId === msg.id}
                                onClick={() => dispatchMessage(msg)}
                                className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1 transition-colors"
                                title="Enviar mensagem agora"
                              >
                                <Send className="w-3.5 h-3.5" />
                                {sendingId === msg.id ? 'Enviando...' : 'Enviar Agora'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditMessageModal(msg)}
                                className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                title="Editar"
                              >
                                <Edit className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(msg)}
                                className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                title="Excluir"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CONNECTION / QR CODE */}
      {subTab === 'connection' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Configuração da Conexão WhatsApp</h2>
                <p className="text-xs text-slate-500">
                  Suporte a Baileys integrado (QR Code direto no sistema), Evolution API, WPPConnect ou WhatsApp Web Direto.
                </p>
              </div>
              <button
                type="button"
                onClick={fetchStatus}
                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                title="Atualizar status"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGatewayConfig} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                    Modo / Provedor
                  </label>
                  <select
                    value={providerInput}
                    onChange={e => setProviderInput(e.target.value as ProviderType)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:border-brand-primary"
                  >
                    <option value="baileys">Baileys Integrado (QR Code Real no App)</option>
                    <option value="web_direct">WhatsApp Web Direto (Abrir Conversa)</option>
                    <option value="evolution">Evolution API Externa</option>
                    <option value="wppconnect">WPPConnect Server Externo</option>
                    <option value="custom_webhook">Webhook / Gateway Customizado</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                    Nome da Sessão / Instância
                  </label>
                  <input
                    type="text"
                    value={instanceInput}
                    onChange={e => setInstanceInput(e.target.value)}
                    disabled={providerInput === 'web_direct'}
                    placeholder="seg-factoring"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary disabled:opacity-50"
                  />
                </div>
              </div>

              {providerInput !== 'web_direct' && providerInput !== 'baileys' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                      URL do Servidor (HTTPS/HTTP Público)
                    </label>
                    <input
                      type="url"
                      value={baseUrlInput}
                      onChange={e => setBaseUrlInput(e.target.value)}
                      placeholder="https://api-whatsapp.seudominio.com"
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                      API Key / Token {gatewayStatus?.hasApiKey && '(Configurada)'}
                    </label>
                    <input
                      type="password"
                      value={apiKeyInput}
                      onChange={e => setApiKeyInput(e.target.value)}
                      placeholder={
                        gatewayStatus?.hasApiKey
                          ? '•••••••• (deixe vazio para manter)'
                          : 'Informe o token da instância'
                      }
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={loadingGateway}
                  className="px-4 py-2.5 bg-brand-dark text-white rounded-xl text-sm font-bold hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  Salvar Modo
                </button>
                {providerInput !== 'web_direct' && (
                  <>
                    <button
                      type="button"
                      disabled={loadingGateway}
                      onClick={handleConnectGateway}
                      className="px-4 py-2.5 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-2 transition-colors shadow-sm"
                    >
                      <QrCode className="w-4 h-4" />
                      {loadingGateway ? 'Gerando QR Code...' : 'Gerar QR Code Real'}
                    </button>
                    {(gatewayStatus?.connected || gatewayStatus?.qrCode) && (
                      <button
                        type="button"
                        disabled={loadingGateway}
                        onClick={handleDisconnectGateway}
                        className="px-4 py-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-sm font-bold hover:bg-rose-100 transition-colors"
                      >
                        Desconectar / Limpar Sessão
                      </button>
                    )}
                  </>
                )}
              </div>
            </form>

            {/* Test dispatch */}
            <div className="pt-4 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Disparo de Teste Rápido
              </h3>
              <form onSubmit={handleSendTest} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={testPhone}
                  onChange={e => setTestPhone(e.target.value)}
                  placeholder="DDD + Número (ex: 62999999999)"
                  className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                />
                <input
                  type="text"
                  value={testText}
                  onChange={e => setTestText(e.target.value)}
                  placeholder="Mensagem de teste..."
                  className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                />
                <button
                  type="submit"
                  disabled={loadingGateway}
                  className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700 inline-flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" /> Testar Envio
                </button>
              </form>
            </div>

            {/* Webhook Inbound Feed */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Webhook / Mensagens Recebidas Recentemente
                  </h3>
                  <p className="text-xs text-slate-500">
                    Mensagens recebidas via Baileys ou enviadas pelo seu gateway aparecem aqui e na aba Conversas.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyWebhook}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
                >
                  {copiedWebhook ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedWebhook ? 'Copiado' : 'Copiar URL Webhook'}
                </button>
              </div>
              <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs text-slate-700 break-all">
                {webhookUrl}
              </div>

              {gatewayStatus && gatewayStatus.inboundEvents.length > 0 ? (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {gatewayStatus.inboundEvents.map(ev => (
                    <div key={ev.id} className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800">{ev.from}</p>
                        <p className="text-xs text-slate-600 mt-0.5 break-words">{ev.text}</p>
                      </div>
                      <span className="text-[11px] text-slate-400 whitespace-nowrap">
                        {new Date(ev.timestamp).toLocaleTimeString('pt-BR')}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">Nenhum evento recebido ainda.</p>
              )}
            </div>
          </div>

          {/* Right column: QR Code Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col items-center justify-center text-center space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Pareamento do Aparelho (Baileys)</h3>
            {gatewayStatus?.qrCode ? (
              <div className="p-3 bg-white border-2 border-emerald-500 rounded-2xl shadow-sm">
                <img
                  src={gatewayStatus.qrCode}
                  alt="QR Code WhatsApp"
                  className="w-56 h-56 object-contain"
                />
              </div>
            ) : gatewayStatus?.connected ? (
              <div className="w-56 h-56 rounded-2xl border-2 border-emerald-200 bg-emerald-50 flex flex-col items-center justify-center p-4 gap-2">
                <CheckCircle2 className="w-12 h-12 text-emerald-600" />
                <p className="text-sm font-bold text-emerald-800">WhatsApp Conectado!</p>
                {gatewayStatus.phoneNumber && (
                  <p className="text-xs font-mono text-emerald-700">+{gatewayStatus.phoneNumber}</p>
                )}
                <button
                  type="button"
                  onClick={() => setSubTab('chat')}
                  className="mt-2 px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700"
                >
                  Ir para Conversas
                </button>
              </div>
            ) : (
              <div className="w-56 h-56 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center p-4 gap-3">
                <QrCode className="w-12 h-12 text-slate-300" />
                <p className="text-xs text-slate-500">
                  {gatewayStatus?.provider === 'web_direct'
                    ? 'Modo WhatsApp Web Direto não precisa de QR Code aqui.'
                    : 'Clique abaixo para gerar o QR Code real e parear seu celular.'}
                </p>
                {providerInput !== 'web_direct' && (
                  <button
                    type="button"
                    disabled={loadingGateway}
                    onClick={handleConnectGateway}
                    className="px-3.5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {loadingGateway ? 'Gerando...' : 'Gerar QR Code Real'}
                  </button>
                )}
              </div>
            )}
            <p className="text-xs text-slate-600 leading-relaxed">
              {gatewayStatus?.statusMessage || 'Carregando status do servidor...'}
            </p>
          </div>
        </div>
      )}

      {/* TAB 3: FOLLOW-UPS QUEUE */}
      {subTab === 'followups' && (
        <div className="space-y-4">
          {followUpLeads.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-200 py-16 text-center">
              <Clock className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800">Nenhum follow-up agendado</h3>
              <p className="text-sm text-slate-500 mt-1">
                Defina datas de próximo contato nos cards do Kanban para acompanhá-los aqui.
              </p>
              <button
                type="button"
                onClick={onOpenKanban}
                className="mt-4 px-4 py-2 bg-brand-dark text-white rounded-xl text-sm font-bold hover:bg-slate-800"
              >
                Abrir Kanban CRM
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {followUpLeads.map(lead => {
                const todayStr = new Date().toISOString().split('T')[0];
                const isOverdueOrToday = (lead.nextFollowUpAt || '') <= todayStr;
                return (
                  <div
                    key={lead.id}
                    className={`bg-white rounded-2xl border p-5 space-y-3 ${
                      isOverdueOrToday ? 'border-amber-400' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900">{lead.name}</p>
                        <p className="text-xs text-slate-500">{lead.subject || 'Sem assunto'}</p>
                      </div>
                      {isOverdueOrToday && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 animate-pulse">
                          <Clock className="w-3.5 h-3.5" /> Retorno Agora
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 space-y-1">
                      <p>
                        Data prevista:{' '}
                        <span className="font-bold text-slate-900">
                          {lead.nextFollowUpAt
                            ? new Date(lead.nextFollowUpAt + 'T12:00:00').toLocaleDateString('pt-BR')
                            : '-'}
                        </span>
                      </p>
                      {lead.nextFollowUpNote && (
                        <p className="text-slate-500 italic">"{lead.nextFollowUpNote}"</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleQuickFollowUpWhatsApp(lead)}
                        className="flex-1 px-3 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> Disparar WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCompleteFollowUp(lead)}
                        className="px-3 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-200 inline-flex items-center gap-1"
                        title="Marcar follow-up como concluído"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Concluir
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* NEW CHAT MODAL */}
      {showNewChatModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Iniciar Nova Conversa</h3>
              <button
                type="button"
                onClick={() => setShowNewChatModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleStartNewChat} className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  Nome do Contato (Opcional)
                </label>
                <input
                  type="text"
                  value={newChatName}
                  onChange={e => setNewChatName(e.target.value)}
                  placeholder="Ex: João Silva"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  WhatsApp (DDD + Número)
                </label>
                <input
                  type="text"
                  value={newChatPhone}
                  onChange={e => setNewChatPhone(e.target.value)}
                  placeholder="62999999999"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewChatModal(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700"
                >
                  Abrir Chat
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SCHEDULE / EDIT MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editingMsg ? 'Editar Mensagem Programada' : 'Programar Mensagem WhatsApp'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-500 mb-1.5">
                  Origem do Destinatário
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'lead', label: 'Lead do CRM' },
                      { id: 'client', label: 'Cliente Cadastrado' },
                      { id: 'manual', label: 'Digitar Manual' },
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSourceType(opt.id)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-colors ${
                        sourceType === opt.id
                          ? 'bg-brand-dark text-white border-brand-dark'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {sourceType === 'lead' && (
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Selecionar Lead
                  </label>
                  <select
                    value={selectedLeadId}
                    onChange={e => {
                      const id = e.target.value;
                      setSelectedLeadId(id);
                      const found = leads.find(l => l.id === id);
                      if (found) {
                        setRecipientName(found.name);
                        setPhone(found.phone);
                      }
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  >
                    <option value="">Escolha um contato do Kanban...</option>
                    {leads.map(l => (
                      <option key={l.id} value={l.id}>
                        {l.name} — {l.phone} ({l.subject})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {sourceType === 'client' && (
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Selecionar Cliente
                  </label>
                  <select
                    value={selectedClientId}
                    onChange={e => {
                      const id = e.target.value;
                      setSelectedClientId(id);
                      const found = clients.find(c => c.id === id);
                      if (found) {
                        setRecipientName(found.name);
                        setPhone(found.phone);
                      }
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  >
                    <option value="">Escolha um cliente...</option>
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.phone ? `— ${c.phone}` : '(Sem telefone)'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Nome
                  </label>
                  <input
                    type="text"
                    value={recipientName}
                    onChange={e => setRecipientName(e.target.value)}
                    placeholder="Nome do contato"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    WhatsApp (DDD + Número)
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder="62999999999"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Assunto / Tipo
                  </label>
                  <select
                    value={category}
                    onChange={e => setCategory(e.target.value as ScheduledMessageCategory)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Data e Hora
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={e => setScheduledFor(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Recorrência
                  </label>
                  <select
                    value={recurrence}
                    onChange={e => setRecurrence(e.target.value as ScheduledMessageRecurrence)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  >
                    {Object.entries(RECURRENCE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-bold uppercase text-slate-500">
                    Mensagem (use {'{nome}'} e {'{empresa}'})
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_TEMPLATES.map(tpl => (
                      <button
                        key={tpl.label}
                        type="button"
                        onClick={() => {
                          setMessageText(tpl.text);
                          setCategory(tpl.category);
                        }}
                        className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={messageText}
                  onChange={e => setMessageText(e.target.value)}
                  placeholder="Digite a mensagem que será enviada..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                  required
                />
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700 shadow-sm"
                >
                  Salvar Agendamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDelete && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="p-2.5 bg-rose-50 rounded-xl">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Confirmar Exclusão</h3>
                <p className="text-xs text-slate-500">Esta ação não poderá ser desfeita.</p>
              </div>
            </div>
            <p className="text-sm text-slate-700">
              Deseja excluir a mensagem programada para{' '}
              <span className="font-bold">{confirmDelete.recipientName}</span>?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteMessage(confirmDelete.id);
                  setConfirmDelete(null);
                  setFeedback({ type: 'success', text: 'Agendamento excluído.' });
                }}
                className="px-4 py-2 bg-rose-600 text-white rounded-xl text-sm font-bold hover:bg-rose-700"
              >
                Sim, Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
