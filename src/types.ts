/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ClientStatus = 'active' | 'blocked';
export type TransactionStatus = 'active' | 'returned' | 'liquidated';
export type OperationType = 'cheque' | 'promissoria' | 'nota_fiscal';

export interface Client {
  id: string;
  code?: string;
  name: string;
  document: string; // CPF or CNPJ
  email: string;
  phone: string;
  address: string;
  creditLimit: number;
  status: ClientStatus;
  observations: string;
  createdAt: string;
}

export interface Bank {
  id: string;
  name: string;
  code: string; // BACEN/COMPE
  agency: string;
  observations: string;
  createdAt?: string;
}

export interface Installment {
  id: string;
  dueDate: string;
  value: number;
  status: 'pending' | 'paid' | 'overdue';
}

export interface Transaction {
  id: string;
  clientId: string;
  bankId: string;
  operationType?: OperationType;
  checkNumber: string;
  grossValue: number;
  interestRate: number;
  netValue: number;
  issueDate: string;
  dueDate: string;
  issuer: string;
  installments: number;
  status: TransactionStatus;
  returnReason?: string;
  returnedAt?: string;
  returnedInterestRate?: number;
  returnedFine?: number;
  resolvedAt?: string;
  resolvedAmount?: number;
  createdAt: string;
}

export type ExpenseCategory = 'advocacia' | 'escritorio' | 'particular' | 'outros';
export type ExpenseRecurrence = 'none' | 'weekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'yearly';
export type ExpenseStatus = 'pending' | 'paid';

export interface ExpenseAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface Expense {
  id: string;
  name: string;
  category: ExpenseCategory;
  amount: number;
  dueDate: string;
  isRecurring: boolean;
  recurrenceFrequency: ExpenseRecurrence;
  status: ExpenseStatus;
  paidAt?: string;
  description: string;
  observations: string;
  attachments?: ExpenseAttachment[];
  createdAt: string;
}

export type CrmStage =
  | 'novo_contato'
  | 'qualificacao'
  | 'proposta'
  | 'follow_up'
  | 'fechado'
  | 'perdido';

export type CrmQualification = 'frio' | 'morno' | 'quente' | 'vip';

export interface CrmActivity {
  id: string;
  type: 'nota' | 'whatsapp' | 'ligacao' | 'etapa' | 'follow_up';
  description: string;
  createdAt: string;
}

export interface CrmLead {
  id: string;
  name: string;
  phone: string;
  email?: string;
  document?: string;
  clientId?: string;
  subject: string;
  stage: CrmStage;
  qualification: CrmQualification;
  score: number;
  estimatedValue: number;
  origin: string;
  nextFollowUpAt?: string;
  nextFollowUpNote?: string;
  notes: string;
  activities?: CrmActivity[];
  createdAt: string;
}

export type ScheduledMessageStatus = 'pending' | 'sent' | 'failed' | 'cancelled';
export type ScheduledMessageRecurrence = 'once' | 'daily' | 'weekly' | 'monthly';
export type ScheduledMessageCategory = 'follow_up' | 'cobranca' | 'boas_vindas' | 'lembrete' | 'outro';

export interface ScheduledMessage {
  id: string;
  leadId?: string;
  clientId?: string;
  recipientName: string;
  phone: string;
  message: string;
  category: ScheduledMessageCategory;
  scheduledFor: string; // ISO or YYYY-MM-DDTHH:mm
  recurrence: ScheduledMessageRecurrence;
  status: ScheduledMessageStatus;
  sentAt?: string;
  dispatchMode?: 'api' | 'whatsapp_web';
  errorMessage?: string;
  createdAt: string;
}

export interface SystemSettings {
  companyName: string;
  defaultInterestRate: number;
  logoUrl?: string;
  defaultReturnedInterestRate?: number;
  defaultReturnedFine?: number;
}

export interface AppUser {
  id: string;
  username: string;
  role: 'admin' | 'operator';
  name: string;
}

export type View = 
  | 'dashboard' 
  | 'clients' 
  | 'banks' 
  | 'discount' 
  | 'history' 
  | 'returned' 
  | 'crm-kanban'
  | 'whatsapp-crm'
  | 'financial-control'
  | 'expenses'
  | 'report-client' 
  | 'report-period' 
  | 'report-date' 
  | 'report-type' 
  | 'report-code'
  | 'report-returned'
  | 'report-open'
  | 'report-expenses'
  | 'users'
  | 'settings';

export interface SystemNotification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'error' | 'success';
  read: boolean;
  createdAt: string;
  metadata?: {
    transactionId?: string;
    clientId?: string;
  };
}
