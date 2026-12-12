import { z } from 'zod';

/**
 * Accounts the application posts to automatically. Each company maps every role to one of its
 * postable accounts; the defaults come from the NC 01 draft chart (pending accountant review).
 */
export const SYSTEM_ACCOUNT_ROLES = [
  'CLIENTS',
  'SUPPLIERS',
  'DEFAULT_REVENUE',
  'DEFAULT_EXPENSE',
  'TVA_COLLECTED',
  'TVA_DEDUCTIBLE',
  'TVA_DEDUCTIBLE_FIXED_ASSETS',
  'TVA_CREDIT',
  'TVA_PAYABLE',
  'RS_PAYABLE',
  'RS_RECEIVABLE',
  'STAMP_DUTY_COLLECTED',
  'STAMP_DUTY_EXPENSE',
  'BANK_DEFAULT',
  'CASH',
  'ROUNDING',
  'EXCHANGE_GAIN',
  'EXCHANGE_LOSS',
  'INTERNAL_TRANSFER',
  'BANK_FEES',
  'IS_INSTALMENTS',
] as const;

export const SystemAccountRoleSchema = z.enum(SYSTEM_ACCOUNT_ROLES);
export type SystemAccountRole = z.infer<typeof SystemAccountRoleSchema>;
