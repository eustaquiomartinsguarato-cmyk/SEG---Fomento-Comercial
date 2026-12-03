/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  LayoutDashboard, 
  Users, 
  Building2, 
  CreditCard, 
  History, 
  RotateCcw, 
  BarChart3, 
  Calendar, 
  CalendarDays, 
  Settings,
  ChevronRight,
  ChevronDown,
  LogOut,
  Bell,
  X,
  Search,
  Hash,
  Columns3,
  MessageCircle,
  Wallet,
  Receipt
} from 'lucide-react';
import { View } from '../types';
import { motion, AnimatePresence } from 'motion/react';

interface SidebarProps {
  activeView: View;
  onViewChange: (view: View) => void;
  authRole: string;
  authName: string;
  onLogout: () => void;
  returnedCount: number;
  urgentExpensesCount?: number;
  urgentCrmCount?: number;
  notificationsCount: number;
  onClearNotifications: () => void;
  showLoader: () => void;
  isMobileOpen?: boolean;
  onMobileClose?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ 
  activeView, 
  onViewChange, 
  authRole, 
  authName, 
  onLogout, 
  returnedCount,
  urgentExpensesCount = 0,
  urgentCrmCount = 0,
  notificationsCount,
  onClearNotifications,
  showLoader,
  isMobileOpen = false,
  onMobileClose
}) => {
  const isSearchView = activeView === 'report-client' || activeView === 'report-type' || activeView === 'report-code';
  const [isSearchOpen, setIsSearchOpen] = useState(isSearchView);

  useEffect(() => {
    if (isSearchView) {
      setIsSearchOpen(true);
    }
  }, [isSearchView]);

  const searchItems = [
    { id: 'report-client', label: 'Por Cliente', icon: BarChart3 },
    { id: 'report-type', label: 'Por Tipo', icon: CreditCard },
    { id: 'report-code', label: 'Por Código', icon: Hash },
  ];

  const menuItems = [
    { id: 'dashboard', label: 'Painel', icon: LayoutDashboard },
    { id: 'clients', label: 'Clientes', icon: Users },
    { id: 'banks', label: 'Bancos', icon: Building2 },
    { type: 'divider', label: 'Operações' },
    { id: 'discount', label: 'Desconto', icon: CreditCard },
    { id: 'history', label: 'Histórico de Transações', icon: History },
    ...(authRole === 'admin' ? [{ id: 'returned', label: 'Cheques Devolvidos a Receber', icon: RotateCcw }] : []),
    { type: 'group', id: 'search-group', label: 'Pesquisa', icon: Search },
    { type: 'divider', label: 'Relatórios' },
    { id: 'report-expenses', label: 'Relatório de Despesas', icon: Receipt },
    { id: 'report-returned', label: 'Cheques Devolvidos', icon: RotateCcw },
    { id: 'report-open', label: 'Títulos em Aberto', icon: History },
    { id: 'report-period', label: 'Por Período', icon: Calendar },
    { id: 'report-date', label: 'Por Data', icon: CalendarDays },
    { type: 'divider', label: 'CRM & WhatsApp' },
    { id: 'crm-kanban', label: 'CRM Kanban & Funil', icon: Columns3 },
    { id: 'whatsapp-crm', label: 'WhatsApp & Agendamentos', icon: MessageCircle },
    { type: 'divider', label: 'Financeiro & Despesas' },
    { id: 'financial-control', label: 'Controle Financeiro', icon: Wallet },
    { id: 'expenses', label: 'Despesas & Compromissos', icon: Receipt },
    { type: 'divider', label: 'Sistema' },
    ...(authRole === 'admin' ? [{ id: 'users', label: 'Gestão de Usuários', icon: Users }] : []),
    { id: 'settings', label: 'Configurações', icon: Settings },
  ];

  return (
    <>
      {/* Backdrop for mobile */}
      <AnimatePresence>
        {isMobileOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onMobileClose}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 md:hidden"
          />
        )}
      </AnimatePresence>

      <aside className={`fixed left-0 top-0 h-screen w-72 bg-brand-dark text-white flex flex-col shadow-xl z-50 print:hidden transition-transform duration-300 ease-out md:translate-x-0 ${
        isMobileOpen ? 'translate-x-0' : '-translate-x-full'
      }`}>
        <div className="p-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-brand-primary rounded-lg flex items-center justify-center font-bold text-xl shadow-lg">
              S
            </div>
            <span className="text-xl font-bold tracking-tight">S.E.G</span>
          </div>
          
          <div className="flex items-center gap-1">
            {notificationsCount > 0 && (
              <button 
                onClick={onClearNotifications}
                className="relative p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-all group"
                title="Limpar Notificações"
              >
                <Bell className="w-5 h-5 group-hover:animate-shake" />
                <span className="absolute top-1 right-1 flex h-4 w-4">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-4 w-4 bg-amber-500 text-[8px] font-black text-white flex items-center justify-center">
                    {notificationsCount}
                  </span>
                </span>
              </button>
            )}

            {/* Mobile close button */}
            <button
              onClick={onMobileClose}
              className="md:hidden p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-all"
              title="Fechar menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-2 custom-scrollbar">
          <ul className="space-y-1">
            {menuItems.map((item, index) => {
              if (item.type === 'divider') {
                return (
                  <li key={`divider-${index}`} className="px-3 pt-4 pb-2 sidebar-divider">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                      {item.label}
                    </span>
                  </li>
                );
              }

              if (item.type === 'group') {
                const Icon = item.icon!;
                return (
                  <li key={item.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setIsSearchOpen(prev => !prev)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 group sidebar-item ${
                        isSearchView && !isSearchOpen
                          ? 'bg-brand-primary text-white shadow-md'
                          : isSearchView
                          ? 'bg-white/10 text-white'
                          : 'text-slate-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <Icon className={`w-5 h-5 shrink-0 ${isSearchView ? 'text-brand-primary' : 'group-hover:text-brand-primary transition-colors'}`} />
                      <span className="text-sm font-medium flex-1 text-left">{item.label}</span>
                      {isSearchOpen ? (
                        <ChevronDown className="w-4 h-4 opacity-70 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 opacity-70 shrink-0" />
                      )}
                    </button>

                    <AnimatePresence initial={false}>
                      {isSearchOpen && (
                        <motion.ul
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.15 }}
                          className="overflow-hidden pl-4 space-y-1 border-l border-white/10 ml-5"
                        >
                          {searchItems.map((subItem) => {
                            const SubIcon = subItem.icon;
                            const isSubActive = activeView === subItem.id;
                            return (
                              <li key={subItem.id}>
                                <button
                                  onClick={() => {
                                    showLoader();
                                    onViewChange(subItem.id as View);
                                    onMobileClose?.();
                                  }}
                                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg transition-all duration-200 group text-left ${
                                    isSubActive
                                      ? 'bg-brand-primary text-white shadow-md'
                                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                                  }`}
                                >
                                  <SubIcon className={`w-4 h-4 shrink-0 ${isSubActive ? 'text-white' : 'group-hover:text-brand-primary transition-colors'}`} />
                                  <span className="text-xs font-medium flex-1">{subItem.label}</span>
                                  {isSubActive && <ChevronRight className="w-3.5 h-3.5 opacity-70 shrink-0" />}
                                </button>
                              </li>
                            );
                          })}
                        </motion.ul>
                      )}
                    </AnimatePresence>
                  </li>
                );
              }

              const Icon = item.icon!;
              const isActive = activeView === item.id;

              return (
                <li key={item.id}>
                  <button
                    onClick={() => {
                      showLoader();
                      onViewChange(item.id as View);
                      onMobileClose?.();
                    }}
                    className={`w-full flex items-start gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 group sidebar-item ${
                      isActive 
                        ? 'bg-brand-primary text-white shadow-md' 
                        : 'text-slate-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${isActive ? 'text-white' : 'group-hover:text-brand-primary transition-colors'}`} />
                    <span className="text-sm font-medium flex-1 text-left">{item.label}</span>
                    {item.id === 'returned' && returnedCount > 0 && (
                      <div className="relative flex items-center justify-center mr-1 shrink-0 self-center">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75"></span>
                        <span className="relative inline-flex items-center justify-center h-5 w-5 rounded-full bg-rose-600 text-[10px] font-black text-white">
                          {returnedCount}
                        </span>
                      </div>
                    )}
                    {item.id === 'expenses' && urgentExpensesCount > 0 && (
                      <div className="relative flex items-center justify-center mr-1 shrink-0 self-center">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75"></span>
                        <span className="relative inline-flex items-center justify-center h-5 w-5 rounded-full bg-rose-600 text-[10px] font-black text-white">
                          {urgentExpensesCount}
                        </span>
                      </div>
                    )}
                    {item.id === 'crm-kanban' && urgentCrmCount > 0 && (
                      <div className="relative flex items-center justify-center mr-1 shrink-0 self-center">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75"></span>
                        <span className="relative inline-flex items-center justify-center h-5 w-5 rounded-full bg-amber-500 text-[10px] font-black text-white">
                          {urgentCrmCount}
                        </span>
                      </div>
                    )}
                    {isActive && <ChevronRight className="w-4 h-4 opacity-70 shrink-0 self-center" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="p-4 border-t border-white/10 sidebar-footer">
          <div className="flex items-center gap-3 px-2 mb-4 sidebar-footer-profile">
            <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-xs font-bold ring-2 ring-brand-primary/20 shrink-0 animate-pulse">
              {authName?.[0] || 'U'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold truncate text-slate-200">{authName}</p>
              <p className="text-[10px] text-brand-primary/70 font-bold uppercase tracking-wider">{authRole}</p>
            </div>
          </div>
          <button 
            onClick={() => {
              onMobileClose?.();
              onLogout();
            }}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-slate-500 hover:text-white hover:bg-rose-500/10 transition-all group"
          >
            <LogOut className="w-4 h-4 group-hover:text-rose-400 shrink-0" />
            <span className="text-xs font-bold uppercase tracking-widest">Sair do Sistema</span>
          </button>
        </div>
      </aside>
    </>
  );
};
