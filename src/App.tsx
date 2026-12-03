/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { Dashboard } from './components/Dashboard';
import { ClientManager } from './components/ClientManager';
import { BankManager } from './components/BankManager';
import { DiscountForm } from './components/DiscountForm';
import { TransactionHistory } from './components/TransactionHistory';
import { ReportGenerator } from './components/ReportGenerator';
import { ReturnedChecksManager } from './components/ReturnedChecksManager';
import { LoginPage, UserRole } from './components/LoginPage';
import { 
  View, 
  Client, 
  Bank, 
  Transaction, 
  SystemSettings, 
  TransactionStatus,
  AppUser,
  Expense,
  CrmLead,
  ScheduledMessage
} from './types';
import { db, saveItem, deleteItem, subscribeToCollection, auth, loginAnonymously } from './lib/firebase';
import { generateId } from './lib/storage';
import { motion, AnimatePresence } from 'motion/react';
import { Settings, Info, CreditCard, LogOut, ExternalLink, AlertCircle, Menu } from 'lucide-react';
import { UserManager } from './components/UserManager';
import { GlobalLoader } from './components/GlobalLoader';
import { ExpenseManager, getNextRecurrenceDate } from './components/ExpenseManager';
import { FinancialControl } from './components/FinancialControl';
import { CrmKanban } from './components/CrmKanban';
import { WhatsAppCrm, getNextMessageDate } from './components/WhatsAppCrm';
import { DueAlertsBanner } from './components/DueAlertsBanner';

export default function App() {
  const [session, setSession] = useState<{ role: UserRole, name: string, username: string } | null>(() => {
    const saved = localStorage.getItem('seg_auth');
    return saved ? JSON.parse(saved) : null;
  });
  const [activeView, setActiveView] = useState<View>('dashboard');
  const [clients, setClients] = useState<Client[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [crmLeads, setCrmLeads] = useState<CrmLead[]>([]);
  const [crmMessages, setCrmMessages] = useState<ScheduledMessage[]>([]);
  const [notifications, setNotifications] = useState<import('./types').SystemNotification[]>([]);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [settings, setSettings] = useState<SystemSettings>({
    companyName: 'S.E.G',
    defaultInterestRate: 3.5,
    defaultReturnedInterestRate: 5.0,
    defaultReturnedFine: 2.0
  });

  const [isFirebaseReady, setIsFirebaseReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showOverlay, setShowOverlay] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [chatTarget, setChatTarget] = useState<{ name: string; phone: string } | null>(null);

  const triggerLoader = () => {
    setShowOverlay(true);
    setTimeout(() => {
      setShowOverlay(false);
    }, 1000);
  };

  const autoDispatchLockRef = React.useRef(false);

  useEffect(() => {
    // Listen for Firebase auth state Changes
    const unsub = auth.onAuthStateChanged(async (user) => {
      if (user) {
        setIsFirebaseReady(true);
      } else {
        // Try to log in anonymously if not logged in
        // This ensures the user always has a session for Firestore
        try {
          await loginAnonymously();
        } catch (err) {
          console.error('Firebase auto-login failed:', err);
        }
        // Always set isFirebaseReady to true since firestore.rules now allow public read/write
        setIsFirebaseReady(true);
      }
    });
    return () => unsub();
  }, []);

  // Initialize data from Firebase only when session and app-session are ready
  useEffect(() => {
    if (!session || !isFirebaseReady) {
      if (!session) setLoading(false);
      return;
    }

    setLoading(true);
    let loadedCount = 0;
    const totalToLoad = 9;

    const checkLoaded = () => {
      loadedCount++;
      if (loadedCount >= totalToLoad) setLoading(false);
    };

    // Solicitar permissão de notificação do navegador
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }

    // Subscriptions with progress tracking
    const unsubClients = subscribeToCollection<Client>('clients', (data) => {
      setClients(data);
      checkLoaded();
    }, 'createdAt');
    
    const unsubBanks = subscribeToCollection<Bank>('banks', (data) => {
      setBanks(data);
      checkLoaded();
    }, 'createdAt');
    
    const unsubTransactions = subscribeToCollection<Transaction>('transactions', (data) => {
      setTransactions(data);
      checkLoaded();
    }, 'createdAt');
    
    const unsubUsers = subscribeToCollection<AppUser>('users', (data) => {
      const adminExists = data.some(u => u.username.toLowerCase() === 'admin');
      const samuelExists = data.some(u => u.username.toLowerCase() === 'samuel');
      const merged = [...data];
      if (!adminExists) {
        merged.unshift({
          id: 'user-admin',
          username: 'admin',
          name: 'Administrador',
          role: 'admin'
        });
      }
      if (!samuelExists) {
        merged.push({
          id: 'user-samuel',
          username: 'samuel',
          name: 'Samuel',
          role: 'operator'
        });
      }
      setUsers(merged);
      checkLoaded();
    }, 'createdAt');
    
    const unsubSettings = subscribeToCollection<SystemSettings>('settings', (data) => {
      if (data.length > 0) setSettings(data[0]);
      checkLoaded();
    });

    const unsubNotifications = subscribeToCollection<import('./types').SystemNotification>('notifications', (data) => {
      setNotifications(data);
      checkLoaded();
    }, 'createdAt');

    const unsubExpenses = subscribeToCollection<Expense>('expenses', (data) => {
      setExpenses(data);
      checkLoaded();
    }, 'createdAt');

    const unsubCrmLeads = subscribeToCollection<CrmLead>('crm_leads', (data) => {
      setCrmLeads(data);
      checkLoaded();
    }, 'createdAt');

    const unsubCrmMessages = subscribeToCollection<ScheduledMessage>('crm_messages', (data) => {
      setCrmMessages(data);
      checkLoaded();
    }, 'createdAt');

    // Migration from localStorage to Firestore (Once)
    const performMigration = async (collName: string, storageKey: string) => {
      try {
        const localData = localStorage.getItem(storageKey);
        if (localData) {
          const parsed = JSON.parse(localData);
          if (Array.isArray(parsed) && parsed.length > 0) {
            console.log(`Migrating ${parsed.length} items to ${collName}...`);
            for (const item of parsed) {
              await saveItem(collName, item);
            }
          }
        }
      } catch (err) {
        console.error(`Migration failed for ${collName}:`, err);
      }
    };

    const runAllMigrations = async () => {
      // Small delay to ensure subscriptions have a chance to return empty
      setTimeout(async () => {
        const migrationDone = localStorage.getItem('firestore_migration_done');
        if (migrationDone) return;

        console.log('Starting migration to Firestore...');
        await performMigration('clients', 'fator_clients');
        await performMigration('banks', 'fator_banks');
        await performMigration('transactions', 'fator_transactions');
        await performMigration('users', 'fator_users');
        await performMigration('settings', 'fator_settings');
        
        localStorage.setItem('firestore_migration_done', 'true');
        console.log('Migration completed.');
      }, 3000);
    };

    runAllMigrations();

    return () => {
      unsubClients();
      unsubBanks();
      unsubTransactions();
      unsubUsers();
      unsubSettings();
      unsubNotifications();
      unsubExpenses();
      unsubCrmLeads();
      unsubCrmMessages();
    };
  }, [session, isFirebaseReady]);

  // Background auto-dispatcher for scheduled WhatsApp messages when external API is connected
  useEffect(() => {
    if (!session) return;

    const runAutoDispatch = async () => {
      if (autoDispatchLockRef.current) return;
      const nowMs = Date.now();
      const dueList = crmMessages.filter(
        m => m.status === 'pending' && m.scheduledFor && new Date(m.scheduledFor).getTime() <= nowMs
      );
      if (dueList.length === 0) return;

      autoDispatchLockRef.current = true;
      try {
        const statusRes = await fetch('/api/whatsapp/status');
        if (!statusRes.ok) return;
        const statusData = (await statusRes.json()) as { connected?: boolean; provider?: string };
        if (!statusData.connected || statusData.provider === 'web_direct') {
          return;
        }

        for (const msg of dueList) {
          const text = msg.message
            .replace(/\{nome\}/gi, msg.recipientName || 'Cliente')
            .replace(/\{empresa\}/gi, settings.companyName || 'S.E.G');
          const sendRes = await fetch('/api/whatsapp/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone: msg.phone, message: text }),
          });
          const sendJson = (await sendRes.json().catch(() => ({}))) as any;
          if (sendRes.ok && sendJson.mode === 'api') {
            await saveItem('crm_messages', {
              ...msg,
              status: 'sent',
              sentAt: new Date().toISOString(),
              dispatchMode: 'api',
              errorMessage: undefined,
            });
            if (msg.recurrence !== 'once') {
              await saveItem('crm_messages', {
                ...msg,
                id: generateId(),
                scheduledFor: getNextMessageDate(msg.scheduledFor, msg.recurrence),
                status: 'pending',
                sentAt: undefined,
                dispatchMode: undefined,
                errorMessage: undefined,
                createdAt: new Date().toISOString(),
              });
            }
          } else if (!sendRes.ok) {
            await saveItem('crm_messages', {
              ...msg,
              status: 'failed',
              errorMessage: sendJson?.error || 'Falha no envio automático',
            });
          }
        }
      } catch {
        // Ignore transient network failures
      } finally {
        autoDispatchLockRef.current = false;
      }
    };

    const timer = setInterval(runAutoDispatch, 30000);
    runAutoDispatch();
    return () => clearInterval(timer);
  }, [session, crmMessages, settings.companyName]);

  const handleSaveClient = async (client: Client) => {
    setLoading(true);
    try {
      await saveItem('clients', client);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteClient = async (id: string) => {
    setLoading(true);
    try {
      await deleteItem('clients', id);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveBank = async (bank: Bank) => {
    setLoading(true);
    try {
      await saveItem('banks', bank);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteBank = async (id: string) => {
    setLoading(true);
    try {
      await deleteItem('banks', id);
    } finally {
      setLoading(false);
    }
  };

  const handleNewTransaction = async (txData: Transaction | Transaction[]) => {
    setLoading(true);
    try {
      const newTxs = Array.isArray(txData) ? txData : [txData];
      for (const tx of newTxs) {
        await saveItem('transactions', tx);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveUser = async (user: AppUser) => {
    setLoading(true);
    try {
      await saveItem('users', user);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteUser = async (id: string) => {
    setLoading(true);
    try {
      await deleteItem('users', id);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveExpense = async (expense: Expense) => {
    setLoading(true);
    try {
      await saveItem('expenses', expense);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    setLoading(true);
    try {
      await deleteItem('expenses', id);
    } finally {
      setLoading(false);
    }
  };

  const handleMarkExpensePaid = async (expense: Expense) => {
    setLoading(true);
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      await saveItem('expenses', {
        ...expense,
        status: 'paid',
        paidAt: todayStr,
      });

      if (expense.isRecurring && expense.recurrenceFrequency !== 'none') {
        const nextDueDate = getNextRecurrenceDate(expense.dueDate, expense.recurrenceFrequency);
        await saveItem('expenses', {
          ...expense,
          id: generateId(),
          dueDate: nextDueDate,
          status: 'pending',
          paidAt: undefined,
          createdAt: new Date().toISOString(),
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveLead = async (lead: CrmLead) => {
    setLoading(true);
    try {
      await saveItem('crm_leads', lead);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteLead = async (id: string) => {
    setLoading(true);
    try {
      await deleteItem('crm_leads', id);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveMessage = async (msg: ScheduledMessage) => {
    setLoading(true);
    try {
      await saveItem('crm_messages', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteMessage = async (id: string) => {
    setLoading(true);
    try {
      await deleteItem('crm_messages', id);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateClientStatus = async (clientId: string, status: 'active' | 'blocked') => {
    setLoading(true);
    try {
      const client = clients.find(c => c.id === clientId);
      if (client) {
        await saveItem('clients', { ...client, status });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateTransaction = async (id: string, status: TransactionStatus, reason?: string) => {
    setLoading(true);
    try {
      const tx = transactions.find(t => t.id === id);
      if (tx) {
        const updatedTx = { 
          ...tx, 
          status, 
          returnReason: reason, 
          returnedAt: status === 'returned' ? new Date().toISOString() : undefined 
        };

        if (status === 'returned') {
          const client = clients.find(c => c.id === tx.clientId);
          
          // Criar notificação interna automática
          const notification: Omit<import('./types').SystemNotification, 'id'> = {
            title: 'Cheque Devolvido!',
            message: `O cheque nº ${tx.checkNumber} de ${tx.issuer} (Valor: R$ ${tx.grossValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}) foi marcado como DEVOLVIDO.`,
            type: 'error',
            read: false,
            createdAt: new Date().toISOString(),
            metadata: {
              transactionId: tx.id,
              clientId: tx.clientId
            }
          };
          await saveItem('notifications', notification);

          // Disparar notificação nativa do navegador (Push)
          if ("Notification" in window && Notification.permission === "granted") {
            new Notification("Alerta Financeiro: Cheque Devolvido", {
              body: `Cheque nº ${tx.checkNumber} - ${tx.issuer} devolvido.`,
              icon: '/icon-192x192.png' // Assumindo que existe, ou omitir
            });
          }

          if (client && client.status === 'active') {
             await saveItem('clients', { ...client, status: 'blocked' });
          }
        } else if (status === 'liquidated' || status === 'active') {
          const client = clients.find(c => c.id === tx.clientId);
          if (client && client.status === 'blocked') {
            const otherReturned = transactions.filter(t => t.clientId === client.id && t.status === 'returned' && t.id !== tx.id);
            if (otherReturned.length === 0) {
              await saveItem('clients', { ...client, status: 'active' });
            }
          }
        }
        await saveItem('transactions', updatedTx);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    setLoading(true);
    try {
      await deleteItem('transactions', id);
    } finally {
      setLoading(false);
    }
  };

  const handleEditTransaction = async (updatedTx: Transaction) => {
    setLoading(true);
    try {
      if (updatedTx.status === 'returned') {
        const client = clients.find(c => c.id === updatedTx.clientId);
        if (client && client.status === 'active') {
          await saveItem('clients', { ...client, status: 'blocked' });
        }
      } else if (updatedTx.status === 'liquidated' || updatedTx.status === 'active') {
        const client = clients.find(c => c.id === updatedTx.clientId);
        if (client && client.status === 'blocked') {
          const otherReturned = transactions.filter(t => t.clientId === client.id && t.status === 'returned' && t.id !== updatedTx.id);
          if (otherReturned.length === 0) {
            await saveItem('clients', { ...client, status: 'active' });
          }
        }
      }
      await saveItem('transactions', updatedTx);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (session?.role !== 'admin') {
      return;
    }
    setLoading(true);
    try {
      const formData = new FormData(e.currentTarget);
      const newSettings: any = {
        companyName: formData.get('companyName') as string,
        defaultInterestRate: Number(formData.get('defaultInterestRate')),
        defaultReturnedInterestRate: Number(formData.get('defaultReturnedInterestRate')),
        defaultReturnedFine: Number(formData.get('defaultReturnedFine')),
        id: settings.id || 'main-settings'
      };
      await saveItem('settings', newSettings);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = (role: UserRole, name: string, username: string) => {
    const sessionData = { role, name, username };
    setSession(sessionData);
    localStorage.setItem('seg_auth', JSON.stringify(sessionData));
  };

  const handleLogout = () => {
    setSession(null);
    localStorage.removeItem('seg_auth');
  };

  if (!session) {
    return <LoginPage onLogin={handleLogin} />;
  }

  const renderContent = () => {
    switch (activeView) {
      case 'dashboard':
        return <Dashboard clients={clients} transactions={transactions} banks={banks} role={session?.role} onNavigate={setActiveView} />;
      case 'clients':
        return <ClientManager clients={clients} onSave={handleSaveClient} onDelete={handleDeleteClient} role={session?.role} />;
      case 'banks':
        return <BankManager banks={banks} onSave={handleSaveBank} onDelete={handleDeleteBank} role={session?.role} />;
      case 'discount':
        return <DiscountForm clients={clients} banks={banks} settings={settings} onConfirm={handleNewTransaction} onGoToHistory={() => setActiveView('history')} />;
      case 'history':
        return (
          <TransactionHistory 
            transactions={transactions} 
            clients={clients} 
            banks={banks} 
            settings={settings}
            onUpdateStatus={handleUpdateTransaction} 
            onDeleteTransaction={handleDeleteTransaction}
            onEditTransaction={handleEditTransaction}
          />
        );
      case 'crm-kanban':
        return (
          <CrmKanban
            leads={crmLeads}
            clients={clients}
            onSaveLead={handleSaveLead}
            onDeleteLead={handleDeleteLead}
            onConvertToClient={handleSaveClient}
            onScheduleMessage={handleSaveMessage}
            onOpenWhatsAppTab={() => setActiveView('whatsapp-crm')}
            onOpenWhatsAppChat={(lead) => {
              setChatTarget({ name: lead.name, phone: lead.phone });
              setActiveView('whatsapp-crm');
            }}
          />
        );
      case 'whatsapp-crm':
        return (
          <WhatsAppCrm
            leads={crmLeads}
            clients={clients}
            messages={crmMessages}
            companyName={settings.companyName || 'S.E.G'}
            onSaveMessage={handleSaveMessage}
            onDeleteMessage={handleDeleteMessage}
            onSaveLead={handleSaveLead}
            onOpenKanban={() => setActiveView('crm-kanban')}
            initialChatTarget={chatTarget}
            onClearInitialChatTarget={() => setChatTarget(null)}
          />
        );
      case 'financial-control':
        return (
          <FinancialControl
            transactions={transactions}
            expenses={expenses}
            onNavigate={setActiveView}
            onMarkExpensePaid={handleMarkExpensePaid}
          />
        );
      case 'expenses':
        return (
          <ExpenseManager
            expenses={expenses}
            onSave={handleSaveExpense}
            onDelete={handleDeleteExpense}
          />
        );
      case 'report-client':
      case 'report-type':
      case 'report-code':
      case 'report-period':
      case 'report-date':
      case 'report-returned':
      case 'report-open':
      case 'report-expenses':
        return <ReportGenerator view={activeView} transactions={transactions} clients={clients} banks={banks} expenses={expenses} />;
      case 'users':
        return <UserManager users={users} onSave={handleSaveUser} onDelete={handleDeleteUser} />;
      case 'returned':
        if (session?.role !== 'admin') {
          return <div className="p-8 text-center text-slate-500 font-bold">Acesso restrito ao administrador.</div>;
        }
        return (
          <ReturnedChecksManager 
            transactions={transactions} 
            clients={clients} 
            banks={banks} 
            settings={settings}
            onEditTransaction={handleEditTransaction}
            onUpdateClientStatus={handleUpdateClientStatus}
          />
        );
      case 'settings':
        return (
          <div className="space-y-6 max-w-2xl">
            <header>
              <h1 className="text-2xl font-bold text-slate-800">Configurações</h1>
              <p className="text-slate-500 text-sm">Personalize os parâmetros globais do sistema.</p>
            </header>
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
              <div className="p-6 bg-slate-50 border-b border-slate-100 flex items-center gap-3">
                <Settings className="w-5 h-5 text-slate-400" />
                <h2 className="font-bold text-slate-700 uppercase text-xs tracking-widest">Ajustes Gerais</h2>
              </div>
              <form onSubmit={handleSaveSettings} className="p-8 space-y-6">
                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-400 uppercase tracking-widest">Nome da Empresa</label>
                  <input name="companyName" defaultValue={settings.companyName} className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold outline-none focus:border-brand-primary" />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-400 uppercase tracking-widest">Taxa de Juros Padrão (%)</label>
                  <div className="relative">
                    <input name="defaultInterestRate" type="number" step="0.1" defaultValue={settings.defaultInterestRate} className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold outline-none focus:border-brand-primary" />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-400">%</span>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-black text-slate-400 uppercase tracking-widest">Taxa Juros Devolvido (% ao Mês)</label>
                    <div className="relative">
                      <input name="defaultReturnedInterestRate" type="number" step="0.1" defaultValue={settings.defaultReturnedInterestRate ?? 5.0} className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold outline-none focus:border-brand-primary" />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-400">%</span>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-black text-slate-400 uppercase tracking-widest">Multa Adicional Devolvido (%)</label>
                    <div className="relative">
                      <input name="defaultReturnedFine" type="number" step="0.1" defaultValue={settings.defaultReturnedFine ?? 2.0} className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold outline-none focus:border-brand-primary" />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-400">%</span>
                    </div>
                  </div>
                </div>
                <button type="submit" className="bg-brand-primary text-white w-full py-4 rounded-xl font-bold shadow-lg shadow-indigo-100 hover:bg-indigo-600 transition-all">
                  Salvar Preferências
                </button>
              </form>
            </div>
            
            <div className="bg-blue-50 border border-blue-100 rounded-2xl p-6 flex gap-4">
              <Info className="w-6 h-6 text-blue-500 shrink-0" />
              <div className="text-sm text-blue-800 space-y-2">
                <p className="font-bold">Sincronização em Tempo Real</p>
                <p>Todos os dados do Factory são persistidos com segurança na nuvem (Firestore) e sincronizados em tempo real entre seus dispositivos.</p>
              </div>
            </div>
          </div>
        );
      default:
        return (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <CreditCard className="w-20 h-20 mb-4 opacity-20" />
            <h3 className="text-xl font-bold uppercase tracking-widest">Em Breve</h3>
            <p>Este módulo de relatório está sendo finalizado.</p>
            <button 
              onClick={() => setActiveView('dashboard')}
              className="mt-6 text-brand-primary font-bold hover:underline"
            >
              Voltar ao Início
            </button>
          </div>
        );
    }
  };

  const handleClearNotifications = async () => {
    for (const notification of notifications) {
      if (!notification.read) {
        await saveItem('notifications', { ...notification, read: true });
      }
    }
  };

  const unreadNotificationsCount = notifications.filter(n => !n.read).length;
  const returnedCount = transactions.filter(t => t.status === 'returned').length;

  const localNow = new Date();
  const localTodayStr = `${localNow.getFullYear()}-${String(localNow.getMonth() + 1).padStart(2, '0')}-${String(localNow.getDate()).padStart(2, '0')}`;
  const todayMidMs = new Date(localTodayStr + 'T12:00:00').getTime();

  const urgentExpensesCount = expenses.filter(exp => {
    if (exp.status !== 'pending' || !exp.dueDate) return false;
    const dueMs = new Date(exp.dueDate + 'T12:00:00').getTime();
    const diffDays = Math.round((dueMs - todayMidMs) / (1000 * 60 * 60 * 24));
    return diffDays <= 3;
  }).length;

  const urgentCrmCount =
    crmLeads.filter(
      l => l.stage !== 'fechado' && l.stage !== 'perdido' && l.nextFollowUpAt && l.nextFollowUpAt <= localTodayStr
    ).length +
    crmMessages.filter(
      m => m.status === 'pending' && m.scheduledFor && new Date(m.scheduledFor).getTime() <= Date.now()
    ).length;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row print:bg-white">
      <GlobalLoader isVisible={showOverlay} />
      
      {/* Mobile Top Header */}
      <header className="md:hidden flex items-center justify-between px-6 py-4 bg-brand-dark text-white shadow-md z-30 sticky top-0 print:hidden">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-brand-primary rounded-lg flex items-center justify-center font-bold text-lg shadow-md">
            S
          </div>
          <span className="text-lg font-bold tracking-tight">S.E.G</span>
        </div>
        <button
          onClick={() => setIsMobileSidebarOpen(true)}
          className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-all"
          title="Abrir menu"
        >
          <Menu className="w-6 h-6" />
        </button>
      </header>

      <Sidebar 
        activeView={activeView} 
        onViewChange={setActiveView} 
        authRole={session.role} 
        authName={session.name} 
        onLogout={handleLogout} 
        returnedCount={returnedCount}
        urgentExpensesCount={urgentExpensesCount}
        urgentCrmCount={urgentCrmCount}
        notificationsCount={unreadNotificationsCount}
        onClearNotifications={handleClearNotifications}
        showLoader={triggerLoader}
        isMobileOpen={isMobileSidebarOpen}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
      />
      
      <main className="md:ml-72 p-4 md:p-10 print:ml-0 print:p-0 relative flex-1 min-w-0">
        {loading && (
          <div className="fixed top-6 right-8 z-[100] flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-full text-[10px] font-bold uppercase tracking-widest shadow-2xl shadow-indigo-200 animate-pulse border border-indigo-400">
            <span className="w-2 h-2 bg-white rounded-full animate-ping" />
            Sincronizando Dados
          </div>
        )}
        <DueAlertsBanner
          expenses={expenses}
          leads={crmLeads}
          messages={crmMessages}
          onNavigate={setActiveView}
          onMarkExpensePaid={handleMarkExpensePaid}
        />
        <AnimatePresence mode="wait">
          <motion.div
            key={activeView}
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.2 }}
          >
            {renderContent()}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
