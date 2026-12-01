/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { 
  Plus, 
  Search, 
  Edit2, 
  Trash2, 
  Lock, 
  Unlock, 
  Mail, 
  Phone, 
  FileText
} from 'lucide-react';
import { Client, ClientStatus } from '../types';
import { generateId } from '../lib/storage';

interface ClientManagerProps {
  clients: Client[];
  onSave: (client: Client) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  role?: string;
}

export const ClientManager: React.FC<ClientManagerProps> = ({ clients, onSave, onDelete, role }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const filteredClients = clients.filter(c => 
    (c.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (c.document || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (c.code || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    try {
      const formData = new FormData(e.currentTarget);
      const rawLimit = (formData.get('creditLimit') as string || '').replace(',', '.').trim();
      const parsedLimit = rawLimit ? Number(rawLimit) : 0;
      
      const clientData: Client = {
        id: editingClient?.id || generateId(),
        code: (formData.get('code') as string || '').trim().substring(0, 5),
        name: (formData.get('name') as string || '').trim(),
        document: (formData.get('document') as string || '').trim(),
        email: (formData.get('email') as string || '').trim(),
        phone: (formData.get('phone') as string || '').trim(),
        address: (formData.get('address') as string || '').trim(),
        creditLimit: isNaN(parsedLimit) ? 0 : parsedLimit,
        status: (editingClient?.status || 'active') as ClientStatus,
        observations: (formData.get('observations') as string || '').trim(),
        createdAt: editingClient?.createdAt || new Date().toISOString(),
      };

      await onSave(clientData);
      closeModal();
    } catch (error) {
      console.error(error);
      alert('Erro ao salvar cliente.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    setLoading(true);
    try {
      await onDelete(id);
      setDeleteConfirmId(null);
    } catch (error) {
      console.error(error);
      alert('Erro ao excluir cliente.');
    } finally {
      setLoading(false);
    }
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingClient(null);
  };

  const toggleStatus = async (client: Client) => {
    const newStatus = client.status === 'active' ? 'blocked' : 'active';
    await onSave({ ...client, status: newStatus as any });
  };

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Clientes</h1>
          <p className="text-slate-500 text-sm">Gerencie sua base de tomadores e limites.</p>
        </div>
        <button 
          onClick={() => setIsModalOpen(true)}
          className="bg-brand-primary text-white px-4 py-2 rounded-lg font-semibold flex items-center gap-2 shadow-lg shadow-indigo-200 hover:bg-indigo-600 transition-colors"
        >
          <Plus className="w-5 h-5" />
          Novo Cliente
        </button>
      </header>

      {/* Filters */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-100 flex flex-wrap gap-4 items-center">
        <div className="relative flex-1 min-w-[300px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input 
            type="text" 
            placeholder="Buscar por nome ou CPF/CNPJ..."
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary transition-all"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {/* Client List */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-500 font-medium border-b border-slate-100 text-[10px] uppercase tracking-wider">
              <tr>
                <th className="px-6 py-4">Nome / Documento</th>
                <th className="px-6 py-4">Contato</th>
                <th className="px-6 py-4">Limite de Crédito</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-slate-400">
                    Nenhum cliente encontrado.
                  </td>
                </tr>
              ) : (
                filteredClients.map((client, index) => (
                  <tr 
                    key={client.id} 
                    className={`transition-colors ${
                      index % 2 === 0 ? 'bg-white' : 'bg-zebra-table'
                    }`}
                  >
                    <td className="px-6 py-4">
                      <div className="font-semibold text-slate-800 flex items-center gap-2">
                        {client.name || <span className="text-slate-400 italic">(Sem nome)</span>}
                        {client.code && (
                          <span className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 text-slate-600 rounded text-[9px] font-mono leading-none">
                            CÓD: {client.code}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500">{client.document || '-'}</div>
                    </td>
                    <td className="px-6 py-4 space-y-1">
                      <div className="flex items-center gap-2 text-slate-600">
                        <Mail className="w-3 h-3 shrink-0" /> {client.email || '-'}
                      </div>
                      <div className="flex items-center gap-2 text-slate-600">
                        <Phone className="w-3 h-3 shrink-0" /> {client.phone || '-'}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-bold text-slate-800">
                        R$ {(client.creditLimit || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <button 
                        onClick={() => (role === 'admin' || client.status === 'active') && toggleStatus(client)}
                        disabled={role !== 'admin' && client.status === 'blocked'}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase transition-colors ${
                          client.status === 'active' 
                            ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' 
                            : 'bg-rose-100 text-rose-700 hover:bg-rose-200'
                        } ${role === 'admin' || (role !== 'admin' && client.status === 'active') ? 'cursor-pointer' : 'cursor-not-allowed opacity-80'}`}
                        title={role !== 'admin' && client.status === 'blocked' ? "Apenas administradores podem desbloquear clientes" : (client.status === 'active' ? "Bloquear Cliente" : "Desbloquear Cliente")}
                      >
                        {client.status === 'active' ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                        {client.status === 'active' ? 'Ativo' : 'Bloqueado'}
                      </button>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {role === 'admin' && client.status === 'blocked' && (
                          <button 
                            onClick={() => toggleStatus(client)}
                            className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors border border-emerald-100"
                            title="Desbloquear Cliente (Ação de Admin)"
                          >
                            <Unlock className="w-4 h-4" />
                          </button>
                        )}
                        <button 
                          onClick={() => { setEditingClient(client); setIsModalOpen(true); }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg text-xs font-bold transition-colors"
                          title="Editar Cliente"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          Editar
                        </button>
                        {role === 'admin' && (
                          <button 
                            onClick={() => setDeleteConfirmId(client.id)}
                            className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="Excluir"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Cadastro/Edição */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-[100] p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-slate-800">
                {editingClient ? 'Editar Cliente' : 'Novo Cliente'}
              </h2>
              <button onClick={closeModal} className="text-slate-400 hover:text-slate-600">
                <Plus className="w-6 h-6 rotate-45" />
              </button>
            </div>
            <form key={editingClient?.id || 'new'} noValidate onSubmit={handleSave} className="p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1 col-span-full md:col-span-1">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Código (até 5 dígitos)</label>
                  <input 
                    name="code" 
                    maxLength={5} 
                    defaultValue={editingClient?.code || ''} 
                    className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 outline-none focus:border-brand-primary placeholder-slate-400 font-mono" 
                    placeholder="Ex: 12345" 
                  />
                </div>
                <div className="space-y-1 col-span-full md:col-span-1">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">CPF/CNPJ</label>
                  <input name="document" defaultValue={editingClient?.document || ''} className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 outline-none focus:border-brand-primary" placeholder="000.000.000-00" />
                </div>
                <div className="col-span-full space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Nome Completo</label>
                  <input name="name" defaultValue={editingClient?.name || ''} className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 outline-none focus:border-brand-primary" placeholder="Ex: João Silva" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">E-mail</label>
                  <input name="email" type="text" defaultValue={editingClient?.email || ''} className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 outline-none focus:border-brand-primary" placeholder="contato@exemplo.com" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Telefone</label>
                  <input name="phone" defaultValue={editingClient?.phone || ''} className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 outline-none focus:border-brand-primary" placeholder="(00) 00000-0000" />
                </div>
                <div className="col-span-full space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Endereço</label>
                  <input name="address" defaultValue={editingClient?.address || ''} className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 outline-none focus:border-brand-primary" placeholder="Rua, Número, Bairro, Cidade - UF" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Limite de Crédito (R$)</label>
                  <input name="creditLimit" type="number" defaultValue={editingClient?.creditLimit ?? ''} className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 outline-none focus:border-brand-primary" step="0.01" placeholder="0,00" />
                </div>
                <div className="col-span-full space-y-1">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Observações</label>
                  <textarea name="observations" defaultValue={editingClient?.observations || ''} className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 outline-none focus:border-brand-primary h-24" />
                </div>
              </div>
              <div className="pt-4 flex justify-end gap-3">
                <button type="button" onClick={closeModal} className="px-6 py-2 border border-slate-200 rounded-lg text-sm font-semibold hover:bg-slate-50">Cancelar</button>
                <button type="submit" disabled={loading} className="bg-brand-primary text-white px-8 py-2 rounded-lg text-sm font-semibold hover:bg-indigo-600 transition-colors disabled:opacity-50">
                  {loading ? 'Salvando...' : (editingClient ? 'Salvar Alterações' : 'Cadastrar Cliente')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-[110] p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl p-8 text-center space-y-6">
            <div className="w-16 h-16 bg-rose-100 rounded-full flex items-center justify-center mx-auto">
              <Trash2 className="w-8 h-8 text-rose-600" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-800">Confirmar Exclusão?</h2>
              <p className="text-slate-500 mt-2">
                Tem certeza que deseja excluir <strong>{clients.find(c => c.id === deleteConfirmId)?.name}</strong>?<br />
                Esta ação <span className="text-rose-600 font-bold underline">não pode ser desfeita</span>.
              </p>
            </div>
            <div className="flex gap-3 pt-4">
              <button 
                onClick={() => setDeleteConfirmId(null)}
                className="flex-1 px-6 py-3 border border-slate-200 rounded-xl text-sm font-semibold hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button 
                onClick={() => deleteConfirmId && handleDelete(deleteConfirmId)}
                disabled={loading}
                className="flex-1 bg-rose-600 text-white px-6 py-3 rounded-xl text-sm font-semibold hover:bg-rose-700 transition-colors shadow-lg shadow-rose-200 disabled:opacity-50"
              >
                {loading ? 'Excluindo...' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
