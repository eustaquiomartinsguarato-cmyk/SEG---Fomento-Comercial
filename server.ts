/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import path from 'path';
import fs from 'fs/promises';
import dns from 'dns/promises';
import net from 'net';
import dotenv from 'dotenv';
import QRCode from 'qrcode';
import pino from 'pino';
import { Boom } from '@hapi/boom';
import {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
  type WASocket,
  type WAMessage,
} from 'baileys';

dotenv.config();

type WhatsAppProvider = 'baileys' | 'web_direct' | 'evolution' | 'wppconnect' | 'custom_webhook';

interface WhatsAppGatewayState {
  provider: WhatsAppProvider;
  baseUrl: string;
  instanceName: string;
  apiKey: string;
  connected: boolean;
  phoneNumber: string;
  qrCode: string | null;
  statusMessage: string;
  lastCheckedAt: string | null;
}

interface InboundWebhookEvent {
  id: string;
  from: string;
  text: string;
  timestamp: string;
  provider: string;
}

interface StoredContact {
  jid: string;
  phone: string;
  name: string;
  notify?: string;
  lid?: string;
  updatedAt: number;
}

interface StoredChat {
  jid: string;
  phone: string;
  name: string;
  lastMessage: string;
  lastTimestamp: number;
  unreadCount: number;
}

interface StoredChatMessage {
  id: string;
  jid: string;
  fromMe: boolean;
  text: string;
  timestamp: number;
  pushName?: string;
}

const gatewayState: WhatsAppGatewayState = {
  provider: process.env.WHATSAPP_API_URL ? 'evolution' : 'baileys',
  baseUrl: process.env.WHATSAPP_API_URL || '',
  instanceName: process.env.WHATSAPP_INSTANCE || 'seg-factoring',
  apiKey: process.env.WHATSAPP_API_KEY || '',
  connected: false,
  phoneNumber: '',
  qrCode: null,
  statusMessage: process.env.WHATSAPP_API_URL
    ? 'Gateway configurado via variáveis de ambiente. Clique em Conectar para gerar QR Code.'
    : 'Baileys integrado pronto. Clique em "Gerar QR Code Real" para parear seu WhatsApp.',
  lastCheckedAt: null,
};

const inboundEvents: InboundWebhookEvent[] = [];
const silentLogger = pino({ level: 'silent' });

const contactsStore = new Map<string, StoredContact>();
const lidToPhoneJid = new Map<string, string>();
const chatsStore = new Map<string, StoredChat>();
const messagesStore = new Map<string, StoredChatMessage[]>();

let baileysSocket: WASocket | null = null;
let baileysConnecting = false;
let baileysManualDisconnect = false;
let baileysReconnectAttempts = 0;
let saveStoreTimer: ReturnType<typeof setTimeout> | null = null;

function getSafeAuthDir(instanceName: string): string {
  const safeName = (instanceName || 'seg-factoring').replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.resolve('.baileys_auth', safeName);
}

function getStoreFilePath(instanceName: string): string {
  return path.join(getSafeAuthDir(instanceName), 'chat_store.json');
}

function isIndividualJid(jid?: string | null): boolean {
  if (!jid) return false;
  if (jid === 'status@broadcast' || jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) {
    return false;
  }
  return jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid');
}

function resolveCanonicalJid(jid?: string | null, altJid?: string | null): string {
  if (altJid && altJid.endsWith('@s.whatsapp.net')) {
    if (jid && jid.endsWith('@lid')) {
      lidToPhoneJid.set(jid, altJid);
    }
    return altJid;
  }
  if (jid && jid.endsWith('@lid')) {
    return lidToPhoneJid.get(jid) || jid;
  }
  return jid || '';
}

function extractPhoneFromJid(jid: string): string {
  return (jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

function extractMessageText(msg: WAMessage): string {
  const content = msg.message;
  if (!content) return '';
  const unwrapped =
    content.ephemeralMessage?.message ||
    content.viewOnceMessage?.message ||
    content.viewOnceMessageV2?.message ||
    content.documentWithCaptionMessage?.message ||
    content;

  if (unwrapped.conversation) return unwrapped.conversation;
  if (unwrapped.extendedTextMessage?.text) return unwrapped.extendedTextMessage.text;
  if (unwrapped.imageMessage) return unwrapped.imageMessage.caption || '[Imagem]';
  if (unwrapped.videoMessage) return unwrapped.videoMessage.caption || '[Vídeo]';
  if (unwrapped.audioMessage) return '[Áudio]';
  if (unwrapped.documentMessage) return `[Documento: ${unwrapped.documentMessage.fileName || 'arquivo'}]`;
  if (unwrapped.stickerMessage) return '[Figurinha]';
  if (unwrapped.contactMessage) return `[Contato: ${unwrapped.contactMessage.displayName || ''}]`;
  if (unwrapped.locationMessage) return '[Localização]';
  if (unwrapped.buttonsResponseMessage?.selectedDisplayText) return unwrapped.buttonsResponseMessage.selectedDisplayText;
  if (unwrapped.listResponseMessage?.title) return unwrapped.listResponseMessage.title;
  return '';
}

function toMsTimestamp(ts: unknown): number {
  if (!ts) return Date.now();
  if (typeof ts === 'number') {
    return ts < 1e12 ? ts * 1000 : ts;
  }
  if (typeof ts === 'object' && ts !== null && 'toNumber' in ts && typeof (ts as any).toNumber === 'function') {
    const n = (ts as any).toNumber();
    return n < 1e12 ? n * 1000 : n;
  }
  const parsed = Number(ts);
  if (!isNaN(parsed) && parsed > 0) {
    return parsed < 1e12 ? parsed * 1000 : parsed;
  }
  return Date.now();
}

function scheduleSaveChatStore() {
  if (saveStoreTimer) return;
  saveStoreTimer = setTimeout(async () => {
    saveStoreTimer = null;
    try {
      const authDir = getSafeAuthDir(gatewayState.instanceName);
      await fs.mkdir(authDir, { recursive: true });
      const payload = {
        contacts: Array.from(contactsStore.values()),
        chats: Array.from(chatsStore.values()),
        messages: Array.from(messagesStore.entries()),
        lidMap: Array.from(lidToPhoneJid.entries()),
      };
      await fs.writeFile(getStoreFilePath(gatewayState.instanceName), JSON.stringify(payload), 'utf8');
    } catch {
      // Non-fatal persistence error
    }
  }, 1200);
}

async function loadChatStore(instanceName: string) {
  contactsStore.clear();
  chatsStore.clear();
  messagesStore.clear();
  lidToPhoneJid.clear();
  try {
    const raw = await fs.readFile(getStoreFilePath(instanceName), 'utf8');
    const data = JSON.parse(raw) as {
      contacts?: StoredContact[];
      chats?: StoredChat[];
      messages?: [string, StoredChatMessage[]][];
      lidMap?: [string, string][];
    };
    if (Array.isArray(data.lidMap)) {
      for (const [lid, pn] of data.lidMap) lidToPhoneJid.set(lid, pn);
    }
    if (Array.isArray(data.contacts)) {
      for (const c of data.contacts) contactsStore.set(c.jid, c);
    }
    if (Array.isArray(data.chats)) {
      for (const ch of data.chats) chatsStore.set(ch.jid, ch);
    }
    if (Array.isArray(data.messages)) {
      for (const [jid, list] of data.messages) messagesStore.set(jid, list);
    }
  } catch {
    // Store file doesn't exist yet
  }
}

function upsertContactRecord(rawContact: {
  id?: string;
  lid?: string;
  phoneNumber?: string;
  name?: string;
  notify?: string;
  verifiedName?: string;
}) {
  const pnJid = rawContact.phoneNumber || (rawContact.id?.endsWith('@s.whatsapp.net') ? rawContact.id : undefined);
  const lid = rawContact.lid || (rawContact.id?.endsWith('@lid') ? rawContact.id : undefined);
  if (lid && pnJid) {
    lidToPhoneJid.set(lid, pnJid);
  }
  const canonicalJid = pnJid || rawContact.id || '';
  if (!isIndividualJid(canonicalJid)) return;

  const existing = contactsStore.get(canonicalJid);
  const phone = extractPhoneFromJid(canonicalJid);
  const displayName =
    rawContact.name?.trim() ||
    rawContact.verifiedName?.trim() ||
    rawContact.notify?.trim() ||
    existing?.name ||
    phone ||
    canonicalJid;

  contactsStore.set(canonicalJid, {
    jid: canonicalJid,
    phone,
    name: displayName,
    notify: rawContact.notify || existing?.notify,
    lid: lid || existing?.lid,
    updatedAt: Date.now(),
  });

  const existingChat = chatsStore.get(canonicalJid);
  if (existingChat && (!existingChat.name || existingChat.name === existingChat.phone) && displayName) {
    chatsStore.set(canonicalJid, { ...existingChat, name: displayName });
  }
}

function recordChatMessage(params: {
  id: string;
  jid: string;
  fromMe: boolean;
  text: string;
  timestamp: number;
  pushName?: string;
  incrementUnread?: boolean;
}) {
  const { id, jid, fromMe, text, timestamp, pushName, incrementUnread } = params;
  if (!isIndividualJid(jid) || !text) return;

  const list = messagesStore.get(jid) || [];
  if (!list.some((m) => m.id === id)) {
    list.push({ id, jid, fromMe, text, timestamp, pushName });
    list.sort((a, b) => a.timestamp - b.timestamp);
    if (list.length > 150) {
      list.splice(0, list.length - 150);
    }
    messagesStore.set(jid, list);
  }

  const contact = contactsStore.get(jid);
  const phone = extractPhoneFromJid(jid);
  const existingChat = chatsStore.get(jid);
  const bestName =
    contact?.name ||
    (!fromMe && pushName ? pushName.trim() : '') ||
    existingChat?.name ||
    phone ||
    jid;

  if (!contact && bestName !== phone) {
    contactsStore.set(jid, {
      jid,
      phone,
      name: bestName,
      notify: pushName,
      updatedAt: Date.now(),
    });
  }

  const isNewer = !existingChat || timestamp >= existingChat.lastTimestamp;
  chatsStore.set(jid, {
    jid,
    phone,
    name: bestName,
    lastMessage: isNewer ? text : existingChat.lastMessage,
    lastTimestamp: isNewer ? timestamp : existingChat.lastTimestamp,
    unreadCount: (existingChat?.unreadCount || 0) + (incrementUnread && !fromMe ? 1 : 0),
  });
}

async function stopBaileysSocket(clearAuth: boolean) {
  baileysManualDisconnect = true;
  baileysReconnectAttempts = 0;
  const sock = baileysSocket;
  baileysSocket = null;
  baileysConnecting = false;
  if (sock) {
    try {
      if (clearAuth) {
        await sock.logout().catch(() => {});
      }
      sock.end(undefined);
    } catch {
      // Ignore cleanup errors
    }
  }
  if (clearAuth) {
    contactsStore.clear();
    chatsStore.clear();
    messagesStore.clear();
    lidToPhoneJid.clear();
    const authDir = getSafeAuthDir(gatewayState.instanceName);
    await fs.rm(authDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function startBaileysSession() {
  if (baileysConnecting) return;
  baileysConnecting = true;
  baileysManualDisconnect = false;

  try {
    if (baileysSocket) {
      try {
        baileysSocket.end(undefined);
      } catch {
        // Ignore
      }
      baileysSocket = null;
    }

    const authDir = getSafeAuthDir(gatewayState.instanceName);
    await fs.mkdir(authDir, { recursive: true });
    if (contactsStore.size === 0 && chatsStore.size === 0) {
      await loadChatStore(gatewayState.instanceName);
    }

    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    let waVersion: [number, number, number] | undefined;
    try {
      const { version } = await fetchLatestBaileysVersion();
      waVersion = version;
    } catch {
      waVersion = undefined;
    }

    gatewayState.statusMessage = 'Iniciando conexão com WhatsApp Web via Baileys...';
    gatewayState.lastCheckedAt = new Date().toISOString();

    const sock = makeWASocket({
      ...(waVersion ? { version: waVersion } : {}),
      auth: state,
      logger: silentLogger,
      browser: Browsers.ubuntu('S.E.G CRM'),
      printQRInTerminal: false,
      markOnlineOnConnect: false,
    });

    baileysSocket = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      if (baileysSocket !== sock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          gatewayState.qrCode = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
          gatewayState.connected = false;
          gatewayState.statusMessage = 'QR Code real gerado via Baileys! Escaneie no WhatsApp > Dispositivos conectados.';
          gatewayState.lastCheckedAt = new Date().toISOString();
        } catch {
          gatewayState.statusMessage = 'Erro ao renderizar imagem do QR Code.';
        }
      }

      if (connection === 'open') {
        baileysConnecting = false;
        baileysReconnectAttempts = 0;
        const rawUserId = sock.user?.id || '';
        const cleanPhone = rawUserId.split(':')[0].split('@')[0];
        gatewayState.connected = true;
        gatewayState.qrCode = null;
        gatewayState.phoneNumber = cleanPhone;
        gatewayState.statusMessage = cleanPhone
          ? `Conectado via Baileys no número +${cleanPhone}. Contatos e conversas sincronizados!`
          : 'WhatsApp conectado via Baileys e pronto para conversar!';
        gatewayState.lastCheckedAt = new Date().toISOString();
      }

      if (connection === 'close') {
        baileysConnecting = false;
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;
        const isRestartRequired = statusCode === DisconnectReason.restartRequired;

        if (baileysManualDisconnect) {
          gatewayState.connected = false;
          gatewayState.qrCode = null;
          gatewayState.statusMessage = 'Sessão Baileys desconectada manualmente.';
          gatewayState.lastCheckedAt = new Date().toISOString();
          return;
        }

        if (isLoggedOut) {
          await fs.rm(authDir, { recursive: true, force: true }).catch(() => {});
          contactsStore.clear();
          chatsStore.clear();
          messagesStore.clear();
          baileysSocket = null;
          gatewayState.connected = false;
          gatewayState.qrCode = null;
          gatewayState.phoneNumber = '';
          gatewayState.statusMessage = 'Aparelho desconectado. Clique em "Gerar QR Code Real" para parear novamente.';
          gatewayState.lastCheckedAt = new Date().toISOString();
          return;
        }

        if (isRestartRequired || baileysReconnectAttempts < 4) {
          baileysReconnectAttempts += 1;
          gatewayState.connected = false;
          gatewayState.statusMessage = 'Reconectando sessão Baileys...';
          gatewayState.lastCheckedAt = new Date().toISOString();
          setTimeout(() => {
            if (!baileysManualDisconnect && gatewayState.provider === 'baileys') {
              startBaileysSession().catch(() => {});
            }
          }, 1500);
        } else {
          gatewayState.connected = false;
          gatewayState.qrCode = null;
          gatewayState.statusMessage = 'Não foi possível manter a conexão com o WhatsApp. Clique em "Gerar QR Code Real" novamente.';
          gatewayState.lastCheckedAt = new Date().toISOString();
        }
      }
    });

    sock.ev.on('messaging-history.set', ({ contacts, chats, messages, lidPnMappings }) => {
      if (Array.isArray(lidPnMappings)) {
        for (const mapping of lidPnMappings) {
          if (mapping.lid && mapping.pn) {
            lidToPhoneJid.set(mapping.lid, mapping.pn);
          }
        }
      }
      if (Array.isArray(contacts)) {
        for (const c of contacts) upsertContactRecord(c);
      }
      if (Array.isArray(chats)) {
        for (const ch of chats) {
          const jid = resolveCanonicalJid(ch.id);
          if (!isIndividualJid(jid)) continue;
          const phone = extractPhoneFromJid(jid);
          const contact = contactsStore.get(jid);
          const existing = chatsStore.get(jid);
          const ts = toMsTimestamp(ch.conversationTimestamp || existing?.lastTimestamp);
          chatsStore.set(jid, {
            jid,
            phone,
            name: contact?.name || ch.name || existing?.name || phone,
            lastMessage: existing?.lastMessage || '',
            lastTimestamp: ts,
            unreadCount: ch.unreadCount || existing?.unreadCount || 0,
          });
        }
      }
      if (Array.isArray(messages)) {
        for (const msg of messages) {
          const jid = resolveCanonicalJid(msg.key.remoteJid, msg.key.remoteJidAlt);
          const text = extractMessageText(msg);
          if (!jid || !text) continue;
          recordChatMessage({
            id: msg.key.id || `${jid}_${toMsTimestamp(msg.messageTimestamp)}`,
            jid,
            fromMe: Boolean(msg.key.fromMe),
            text,
            timestamp: toMsTimestamp(msg.messageTimestamp),
            pushName: msg.pushName || undefined,
            incrementUnread: false,
          });
        }
      }
      scheduleSaveChatStore();
    });

    sock.ev.on('contacts.upsert', (contacts) => {
      for (const c of contacts) upsertContactRecord(c);
      scheduleSaveChatStore();
    });

    sock.ev.on('contacts.update', (updates) => {
      for (const u of updates) {
        if (u.id) upsertContactRecord(u as any);
      }
      scheduleSaveChatStore();
    });

    sock.ev.on('chats.upsert', (chats) => {
      for (const ch of chats) {
        const jid = resolveCanonicalJid(ch.id);
        if (!isIndividualJid(jid)) continue;
        const phone = extractPhoneFromJid(jid);
        const contact = contactsStore.get(jid);
        const existing = chatsStore.get(jid);
        chatsStore.set(jid, {
          jid,
          phone,
          name: contact?.name || ch.name || existing?.name || phone,
          lastMessage: existing?.lastMessage || '',
          lastTimestamp: toMsTimestamp(ch.conversationTimestamp || existing?.lastTimestamp),
          unreadCount: ch.unreadCount ?? existing?.unreadCount ?? 0,
        });
      }
      scheduleSaveChatStore();
    });

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      for (const msg of messages) {
        if (!msg.message) continue;
        const jid = resolveCanonicalJid(msg.key.remoteJid, msg.key.remoteJidAlt);
        if (!isIndividualJid(jid)) continue;
        const text = extractMessageText(msg);
        if (!text) continue;

        const ts = toMsTimestamp(msg.messageTimestamp);
        recordChatMessage({
          id: msg.key.id || Math.random().toString(36).slice(2, 10),
          jid,
          fromMe: Boolean(msg.key.fromMe),
          text,
          timestamp: ts,
          pushName: msg.pushName || undefined,
          incrementUnread: type === 'notify' && !msg.key.fromMe,
        });

        if (!msg.key.fromMe) {
          inboundEvents.unshift({
            id: msg.key.id || Math.random().toString(36).slice(2, 10),
            from: extractPhoneFromJid(jid) || jid,
            text: String(text).slice(0, 500),
            timestamp: new Date(ts).toISOString(),
            provider: 'baileys',
          });
          if (inboundEvents.length > 50) {
            inboundEvents.length = 50;
          }
        }
      }
      scheduleSaveChatStore();
    });
  } catch (err: any) {
    baileysConnecting = false;
    gatewayState.connected = false;
    gatewayState.statusMessage = err?.message || 'Falha ao inicializar sessão Baileys.';
    gatewayState.lastCheckedAt = new Date().toISOString();
  }
}

function isPrivateOrLoopbackIP(ip: string): boolean {
  if (!net.isIP(ip)) return true;
  if (ip === '::1' || ip === '0.0.0.0') return true;
  if (ip.startsWith('::ffff:')) {
    return isPrivateOrLoopbackIP(ip.slice(7));
  }
  const parts = ip.split('.').map(Number);
  if (parts.length === 4) {
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
    return true;
  }
  return false;
}

async function validateExternalUrl(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('A URL do servidor deve começar com http:// ou https://');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Endereços locais ou internos não são permitidos por segurança.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrLoopbackIP(hostname)) {
      throw new Error('IPs privados ou de loopback não são permitidos.');
    }
  } else {
    const resolved = await dns.lookup(hostname, { all: true });
    if (!resolved.length || resolved.some((r) => isPrivateOrLoopbackIP(r.address))) {
      throw new Error('O domínio informado resolve para um IP privado não permitido.');
    }
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function normalizePhoneBR(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function verifySameOrigin(req: express.Request): boolean {
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host) as string | undefined;
  if (!origin || !host) return true;
  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

function sanitizeGatewayState() {
  return {
    provider: gatewayState.provider,
    baseUrl: gatewayState.baseUrl,
    instanceName: gatewayState.instanceName,
    hasApiKey: Boolean(gatewayState.apiKey),
    connected: gatewayState.connected,
    phoneNumber: gatewayState.phoneNumber,
    qrCode: gatewayState.qrCode,
    statusMessage: gatewayState.statusMessage,
    lastCheckedAt: gatewayState.lastCheckedAt,
    contactsCount: contactsStore.size,
    chatsCount: chatsStore.size,
    inboundCount: inboundEvents.length,
    inboundEvents: inboundEvents.slice(0, 20),
  };
}

async function createServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));

  // Auto-resume saved Baileys session & chat store on server boot
  await loadChatStore(gatewayState.instanceName);
  if (gatewayState.provider === 'baileys') {
    const credsPath = path.join(getSafeAuthDir(gatewayState.instanceName), 'creds.json');
    fs.access(credsPath)
      .then(() => {
        startBaileysSession().catch(() => {});
      })
      .catch(() => {});
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/whatsapp/status', async (req, res) => {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }

    if (
      gatewayState.provider !== 'web_direct' &&
      gatewayState.provider !== 'baileys' &&
      gatewayState.baseUrl &&
      gatewayState.instanceName
    ) {
      try {
        const safeUrl = await validateExternalUrl(gatewayState.baseUrl);
        if (gatewayState.provider === 'evolution') {
          const response = await fetch(
            `${safeUrl}/instance/connectionState/${encodeURIComponent(gatewayState.instanceName)}`,
            {
              headers: gatewayState.apiKey ? { apikey: gatewayState.apiKey } : {},
              signal: AbortSignal.timeout(5000),
            }
          );
          if (response.ok) {
            const data = (await response.json()) as any;
            const stateStr = data?.instance?.state || data?.state || '';
            gatewayState.connected = stateStr === 'open' || stateStr === 'connected';
            if (gatewayState.connected) {
              gatewayState.qrCode = null;
              gatewayState.statusMessage = 'Instância Evolution API conectada e pronta para envios automáticos.';
            }
            gatewayState.lastCheckedAt = new Date().toISOString();
          }
        }
      } catch {
        // Keep cached state if gateway is momentarily unreachable
      }
    }

    res.json(sanitizeGatewayState());
  });

  app.get('/api/whatsapp/chats', (req, res) => {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }

    const chats = Array.from(chatsStore.values()).sort((a, b) => b.lastTimestamp - a.lastTimestamp);
    const contacts = Array.from(contactsStore.values()).sort((a, b) => a.name.localeCompare(b.name));
    res.json({ chats, contacts });
  });

  app.get('/api/whatsapp/messages/:jid', (req, res) => {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }
    const rawJid = decodeURIComponent(req.params.jid || '');
    const jid = resolveCanonicalJid(rawJid);
    const existingChat = chatsStore.get(jid);
    if (existingChat && existingChat.unreadCount > 0) {
      chatsStore.set(jid, { ...existingChat, unreadCount: 0 });
      scheduleSaveChatStore();
    }
    res.json({
      jid,
      messages: messagesStore.get(jid) || [],
    });
  });

  app.post('/api/whatsapp/config', async (req, res) => {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }

    const { provider, baseUrl, instanceName, apiKey } = req.body || {};
    const validProviders: WhatsAppProvider[] = ['baileys', 'web_direct', 'evolution', 'wppconnect', 'custom_webhook'];
    if (!validProviders.includes(provider)) {
      return res.status(400).json({ error: 'Provedor WhatsApp inválido.' });
    }

    const cleanInstance =
      typeof instanceName === 'string' && instanceName.trim()
        ? instanceName.trim().slice(0, 64)
        : 'seg-factoring';

    if (provider === 'baileys') {
      if (gatewayState.provider !== 'baileys' || gatewayState.instanceName !== cleanInstance) {
        await stopBaileysSocket(false);
        gatewayState.connected = false;
        gatewayState.qrCode = null;
        gatewayState.phoneNumber = '';
      }
      gatewayState.provider = 'baileys';
      gatewayState.instanceName = cleanInstance;
      gatewayState.statusMessage = 'Modo Baileys integrado selecionado. Clique em "Gerar QR Code Real".';
      gatewayState.lastCheckedAt = new Date().toISOString();
      return res.json(sanitizeGatewayState());
    }

    if (provider === 'web_direct') {
      await stopBaileysSocket(false);
      gatewayState.provider = 'web_direct';
      gatewayState.connected = false;
      gatewayState.qrCode = null;
      gatewayState.phoneNumber = '';
      gatewayState.statusMessage = 'Modo WhatsApp Web Direto ativo. Envios abrem conversa pronta no WhatsApp.';
      gatewayState.lastCheckedAt = new Date().toISOString();
      return res.json(sanitizeGatewayState());
    }

    if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
      return res.status(400).json({ error: 'Informe a URL do servidor da API não oficial.' });
    }

    let safeUrl = '';
    try {
      safeUrl = await validateExternalUrl(baseUrl);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'URL inválida.' });
    }

    await stopBaileysSocket(false);
    gatewayState.provider = provider;
    gatewayState.baseUrl = safeUrl;
    gatewayState.instanceName = cleanInstance;
    if (typeof apiKey === 'string' && apiKey.trim()) {
      gatewayState.apiKey = apiKey.trim();
    }
    gatewayState.connected = false;
    gatewayState.qrCode = null;
    gatewayState.phoneNumber = '';
    gatewayState.statusMessage = 'Configuração salva no servidor. Clique em "Gerar QR Code / Conectar".';
    gatewayState.lastCheckedAt = new Date().toISOString();

    return res.json(sanitizeGatewayState());
  });

  app.post('/api/whatsapp/connect', async (req, res) => {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }

    if (gatewayState.provider === 'baileys') {
      if (gatewayState.connected && baileysSocket) {
        return res.json(sanitizeGatewayState());
      }

      gatewayState.qrCode = null;
      baileysReconnectAttempts = 0;
      startBaileysSession().catch(() => {});

      const started = Date.now();
      while (Date.now() - started < 6500) {
        if (gatewayState.qrCode || gatewayState.connected) {
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      return res.json(sanitizeGatewayState());
    }

    if (gatewayState.provider === 'web_direct') {
      return res.json({
        ...sanitizeGatewayState(),
        statusMessage: 'Modo WhatsApp Web Direto não requer QR Code no servidor.',
      });
    }

    if (!gatewayState.baseUrl) {
      return res.status(400).json({ error: 'Configure a URL do servidor antes de conectar.' });
    }

    try {
      const safeUrl = await validateExternalUrl(gatewayState.baseUrl);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (gatewayState.apiKey) {
        headers['apikey'] = gatewayState.apiKey;
        headers['Authorization'] = `Bearer ${gatewayState.apiKey}`;
      }

      let targetEndpoint = '';
      let method: 'GET' | 'POST' = 'GET';

      if (gatewayState.provider === 'evolution') {
        targetEndpoint = `${safeUrl}/instance/connect/${encodeURIComponent(gatewayState.instanceName)}`;
        method = 'GET';
      } else if (gatewayState.provider === 'wppconnect') {
        targetEndpoint = `${safeUrl}/api/${encodeURIComponent(gatewayState.instanceName)}/start-session`;
        method = 'POST';
      } else {
        targetEndpoint = `${safeUrl}/connect`;
        method = 'POST';
      }

      const response = await fetch(targetEndpoint, {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify({ instance: gatewayState.instanceName }) : undefined,
        signal: AbortSignal.timeout(10000),
      });

      const payload = (await response.json().catch(() => ({}))) as any;
      if (!response.ok) {
        return res.status(502).json({
          error: payload?.message || payload?.error || `Gateway retornou status ${response.status}`,
        });
      }

      const rawBase64 = payload?.base64 || payload?.qrcode?.base64 || payload?.qrCodeBase64;
      const rawCode = payload?.code || payload?.qrcode?.code || payload?.qr;

      if (typeof rawBase64 === 'string' && rawBase64.startsWith('data:image')) {
        gatewayState.qrCode = rawBase64;
        gatewayState.connected = false;
        gatewayState.statusMessage = 'Escaneie o QR Code com o WhatsApp do celular para parear.';
      } else if (typeof rawBase64 === 'string' && rawBase64.length > 50) {
        gatewayState.qrCode = `data:image/png;base64,${rawBase64}`;
        gatewayState.connected = false;
        gatewayState.statusMessage = 'Escaneie o QR Code com o WhatsApp do celular para parear.';
      } else if (typeof rawCode === 'string' && rawCode.length > 10) {
        gatewayState.qrCode = await QRCode.toDataURL(rawCode, { width: 280, margin: 2 });
        gatewayState.connected = false;
        gatewayState.statusMessage = 'Escaneie o QR Code com o WhatsApp do celular para parear.';
      } else if (payload?.instance?.state === 'open' || payload?.status === 'CONNECTED' || payload?.connected === true) {
        gatewayState.connected = true;
        gatewayState.qrCode = null;
        gatewayState.statusMessage = 'WhatsApp conectado e autenticado!';
      } else {
        gatewayState.statusMessage = 'Sessão iniciada no gateway. Aguardando leitura do QR Code.';
      }

      gatewayState.lastCheckedAt = new Date().toISOString();
      return res.json(sanitizeGatewayState());
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || 'Não foi possível comunicar com o servidor WhatsApp informado.',
      });
    }
  });

  app.post('/api/whatsapp/disconnect', async (req, res) => {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }
    await stopBaileysSocket(true);
    gatewayState.connected = false;
    gatewayState.qrCode = null;
    gatewayState.phoneNumber = '';
    gatewayState.statusMessage = 'Sessão desconectada e credenciais limpas.';
    gatewayState.lastCheckedAt = new Date().toISOString();
    res.json(sanitizeGatewayState());
  });

  app.post('/api/whatsapp/send', async (req, res) => {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }

    const { phone, jid, message, recipientName } = req.body || {};
    const cleanMessage = String(message || '').trim();
    const rawJid = typeof jid === 'string' && isIndividualJid(jid) ? jid : '';
    const normalizedPhone = normalizePhoneBR(String(phone || extractPhoneFromJid(rawJid) || ''));

    if (!rawJid && (!normalizedPhone || normalizedPhone.length < 10)) {
      return res.status(400).json({ error: 'Número de WhatsApp inválido.' });
    }
    if (!cleanMessage) {
      return res.status(400).json({ error: 'A mensagem não pode estar vazia.' });
    }

    if (gatewayState.provider === 'baileys') {
      if (!baileysSocket || !gatewayState.connected) {
        return res.status(400).json({
          error: 'WhatsApp Baileys ainda não está conectado. Clique em "Gerar QR Code Real" e escaneie com seu celular.',
        });
      }

      try {
        let targetJid = rawJid || `${normalizedPhone}@s.whatsapp.net`;
        if (!rawJid || rawJid.endsWith('@s.whatsapp.net')) {
          try {
            const checked = await baileysSocket.onWhatsApp(normalizedPhone);
            if (checked && checked.length > 0 && checked[0]?.exists && checked[0]?.jid) {
              targetJid = checked[0].jid;
            }
          } catch {
            // Fallback to normalized JID if lookup fails transiently
          }
        }

        const sent = await baileysSocket.sendMessage(targetJid, { text: cleanMessage });
        const msgId = sent?.key?.id || `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const canonicalJid = resolveCanonicalJid(targetJid);

        if (recipientName && !contactsStore.has(canonicalJid)) {
          contactsStore.set(canonicalJid, {
            jid: canonicalJid,
            phone: extractPhoneFromJid(canonicalJid) || normalizedPhone,
            name: String(recipientName).trim(),
            updatedAt: Date.now(),
          });
        }

        recordChatMessage({
          id: msgId,
          jid: canonicalJid,
          fromMe: true,
          text: cleanMessage,
          timestamp: Date.now(),
          incrementUnread: false,
        });
        scheduleSaveChatStore();

        gatewayState.lastCheckedAt = new Date().toISOString();
        return res.json({
          ok: true,
          mode: 'api',
          provider: 'baileys',
          messageId: msgId,
          targetJid: canonicalJid,
        });
      } catch (err: any) {
        return res.status(502).json({
          error: err?.message || 'Erro ao enviar mensagem pela sessão Baileys.',
        });
      }
    }

    if (gatewayState.provider === 'web_direct' || !gatewayState.baseUrl) {
      const fallbackWebUrl = `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(cleanMessage)}`;
      return res.json({
        ok: true,
        mode: 'whatsapp_web',
        fallbackWebUrl,
      });
    }

    try {
      const safeUrl = await validateExternalUrl(gatewayState.baseUrl);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (gatewayState.apiKey) {
        headers['apikey'] = gatewayState.apiKey;
        headers['Authorization'] = `Bearer ${gatewayState.apiKey}`;
      }

      let endpoint = '';
      let bodyPayload: Record<string, unknown> = {};

      if (gatewayState.provider === 'evolution') {
        endpoint = `${safeUrl}/message/sendText/${encodeURIComponent(gatewayState.instanceName)}`;
        bodyPayload = {
          number: normalizedPhone,
          text: cleanMessage,
        };
      } else if (gatewayState.provider === 'wppconnect') {
        endpoint = `${safeUrl}/api/${encodeURIComponent(gatewayState.instanceName)}/send-message`;
        bodyPayload = {
          phone: normalizedPhone,
          message: cleanMessage,
        };
      } else {
        endpoint = safeUrl;
        bodyPayload = {
          instance: gatewayState.instanceName,
          phone: normalizedPhone,
          message: cleanMessage,
        };
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(10000),
      });

      const result = (await response.json().catch(() => ({}))) as any;
      if (!response.ok) {
        return res.status(502).json({
          error: result?.message || result?.error || `Falha no gateway (${response.status})`,
        });
      }

      gatewayState.connected = true;
      gatewayState.lastCheckedAt = new Date().toISOString();

      return res.json({
        ok: true,
        mode: 'api',
        gatewayResponse: result,
      });
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || 'Erro ao enviar mensagem via API não oficial.',
      });
    }
  });

  app.post('/api/whatsapp/webhook', (req, res) => {
    const expectedSecret = process.env.WHATSAPP_WEBHOOK_SECRET;
    if (expectedSecret && req.headers['x-webhook-secret'] !== expectedSecret) {
      return res.status(401).json({ error: 'Webhook secret inválido.' });
    }

    const body = req.body || {};
    const fromRaw =
      body?.data?.key?.remoteJid ||
      body?.from ||
      body?.sender ||
      body?.phone ||
      'Desconhecido';
    const textRaw =
      body?.data?.message?.conversation ||
      body?.data?.message?.extendedTextMessage?.text ||
      body?.text ||
      body?.body ||
      '';

    if (textRaw) {
      inboundEvents.unshift({
        id: Math.random().toString(36).slice(2, 10),
        from: String(fromRaw).replace(/@s\.whatsapp\.net$/, ''),
        text: String(textRaw).slice(0, 500),
        timestamp: new Date().toISOString(),
        provider: gatewayState.provider,
      });
      if (inboundEvents.length > 50) {
        inboundEvents.length = 50;
      }
    }

    res.json({ received: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`S.E.G Server running on http://0.0.0.0:${port}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
