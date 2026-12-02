/**
 * Opening balance reconciliation for businesses migrating to MALVIA after trading has begun.
 * Historical partner capital and the cut-over balance sheet are intentionally separate.
 */
export type OpeningBalanceCategory =
  | 'inventory' | 'cash' | 'bank' | 'wallet' | 'fixed_asset' | 'prepaid'
  | 'customer_receivable' | 'other_asset' | 'supplier_payable' | 'loan' | 'other_liability' | 'historical_expense';

export interface OpeningBalanceLine {
  id: string;
  category: OpeningBalanceCategory;
  label: string;
  amount: number;
  partId?: string;
  quantity?: number;
  unitCost?: number;
  bankAccountId?: string;
  entityId?: string;
}

export interface OpeningPartnerCapital {
  partnerId: string;
  partnerName: string;
  originalContribution: number;
  ownershipPercentage: number;
  /** Positive: amount owed by the business to this partner; negative: amount owed by the partner to the business. */
  currentAccountBalance?: number;
}

export interface OpeningBalanceRecord {
  id: string;
  status: 'draft' | 'approved';
  cutoverDate: string;
  originalOpeningDate?: string;
  originalCapital: number;
  partners: OpeningPartnerCapital[];
  lines: OpeningBalanceLine[];
  notes?: string;
  approvedAt?: string;
  approvedBy?: string;
  createdAt: string;
  createdBy: string;
}

export interface OpeningBalanceSummary {
  assets: number;
  liabilities: number;
  historicalExpenses: number;
  netAssets: number;
  partnerCapital: number;
  partnerCurrentAccountPayable: number;
  partnerCurrentAccountReceivable: number;
  /** Residual accumulated equity at cutover: net assets less historical contributed capital. Historical expenses are informational only because their effect is already reflected in today's assets/liabilities. */
  openingEquityAdjustment: number;
  reconciliationDifference: number;
  assetBreakdown: Record<'inventory' | 'cash' | 'bank' | 'wallet' | 'fixed_asset' | 'prepaid' | 'customer_receivable' | 'other_asset' | 'partnerCurrentAccountReceivable', number>;
  liabilityBreakdown: Record<'supplier_payable' | 'loan' | 'other_liability' | 'partnerCurrentAccountPayable', number>;
}

const roundMoney = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const ASSET_CATEGORIES = new Set<OpeningBalanceCategory>([
  'inventory', 'cash', 'bank', 'wallet', 'fixed_asset', 'prepaid', 'customer_receivable', 'other_asset',
]);

export function summarizeOpeningBalances(record: Pick<OpeningBalanceRecord, 'partners' | 'lines'> & Partial<Pick<OpeningBalanceRecord, 'originalCapital'>>): OpeningBalanceSummary {
  const assetBreakdown: OpeningBalanceSummary['assetBreakdown'] = {
    inventory: 0, cash: 0, bank: 0, wallet: 0, fixed_asset: 0, prepaid: 0, customer_receivable: 0, other_asset: 0, partnerCurrentAccountReceivable: 0,
  };
  let historicalExpenses = 0;
  const liabilityBreakdown: OpeningBalanceSummary['liabilityBreakdown'] = {
    supplier_payable: 0, loan: 0, other_liability: 0, partnerCurrentAccountPayable: 0,
  };
  for (const line of record.lines) {
    if (line.category === 'historical_expense') {
      historicalExpenses += line.amount;
    } else if (ASSET_CATEGORIES.has(line.category)) {
      assetBreakdown[line.category as keyof typeof assetBreakdown] += line.amount;
    } else {
      liabilityBreakdown[line.category as keyof typeof liabilityBreakdown] += line.amount;
    }
  }
  const partnerContributions = record.partners.reduce((sum, p) => sum + p.originalContribution, 0);
  const partnerCapital = roundMoney(record.partners.length ? partnerContributions : Number(record.originalCapital || 0));
  const partnerCurrentAccountPayable = roundMoney(record.partners.reduce((sum, p) => sum + Math.max(0, Number(p.currentAccountBalance || 0)), 0));
  const partnerCurrentAccountReceivable = roundMoney(record.partners.reduce((sum, p) => sum + Math.max(0, -Number(p.currentAccountBalance || 0)), 0));
  assetBreakdown.partnerCurrentAccountReceivable = partnerCurrentAccountReceivable;
  liabilityBreakdown.partnerCurrentAccountPayable = partnerCurrentAccountPayable;
  const assets = roundMoney(Object.values(assetBreakdown).reduce((a, b) => a + b, 0));
  const liabilities = roundMoney(Object.values(liabilityBreakdown).reduce((a, b) => a + b, 0));
  const netAssets = roundMoney(assets - liabilities);
  return {
    assets, liabilities, historicalExpenses: roundMoney(historicalExpenses), netAssets, partnerCapital,
    partnerCurrentAccountPayable, partnerCurrentAccountReceivable,
    // Residual accumulated equity bridges historic contributed capital to the actual cutover position.
    // Historical expenses are memorandum-only: their cash/asset effect is already reflected in today's
    // counted assets and liabilities, so subtracting them again would double-count old expenses.
    // This is an equity classification only; it never creates cash or another asset.
    openingEquityAdjustment: roundMoney(netAssets - partnerCapital),
    reconciliationDifference: roundMoney(netAssets - partnerCapital),
    assetBreakdown, liabilityBreakdown,
  };
}

export type OpeningBalanceValidationError =
  | 'INVALID_DATE' | 'INVALID_AMOUNT' | 'INVALID_PARTNER' | 'INVALID_SHARE_TOTAL'
  | 'INVALID_LINE' | 'INVENTORY_LINE_INVALID' | 'BANK_ACCOUNT_REQUIRED'
  | 'DUPLICATE_LINE' | 'APPROVED_RECORD_IMMUTABLE';

export function validateOpeningBalanceRecord(
  record: OpeningBalanceRecord,
  options: { activeBankAccountIds?: string[]; existingRecord?: OpeningBalanceRecord | null } = {},
): OpeningBalanceValidationError | null {
  if (record.cutoverDate.length !== 10 || record.cutoverDate[4] !== '-' || record.cutoverDate[7] !== '-') return 'INVALID_DATE';
  const date = new Date(record.cutoverDate + 'T00:00:00Z');
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== record.cutoverDate) return 'INVALID_DATE';
  if (!Number.isFinite(record.originalCapital) || record.originalCapital < 0) return 'INVALID_AMOUNT';
  if (options.existingRecord?.status === 'approved') return 'APPROVED_RECORD_IMMUTABLE';
  const ids = new Set<string>();
  for (const line of record.lines) {
    if (!line.id || ids.has(line.id)) return 'DUPLICATE_LINE';
    ids.add(line.id);
    if (!line.label.trim() || !Number.isFinite(line.amount) || line.amount < 0) return 'INVALID_LINE';
    if (line.category === 'inventory') {
      const hasItemDetail = Boolean(line.partId || line.quantity !== undefined || line.unitCost !== undefined);
      if (hasItemDetail && (!line.partId || !Number.isFinite(line.quantity) || (line.quantity || 0) <= 0 ||
          !Number.isFinite(line.unitCost) || (line.unitCost || 0) < 0 ||
          roundMoney((line.quantity || 0) * (line.unitCost || 0)) !== roundMoney(line.amount))) return 'INVENTORY_LINE_INVALID';
    }
    if (line.category === 'bank' &&
        (!line.bankAccountId || !options.activeBankAccountIds?.includes(line.bankAccountId))) return 'BANK_ACCOUNT_REQUIRED';
  }
  for (const partner of record.partners) {
    if (!partner.partnerId || !partner.partnerName.trim() ||
        !Number.isFinite(partner.originalContribution) || partner.originalContribution < 0 ||
        !Number.isFinite(partner.ownershipPercentage) || partner.ownershipPercentage < 0 || partner.ownershipPercentage > 100 ||
        (partner.currentAccountBalance !== undefined && !Number.isFinite(partner.currentAccountBalance))) return 'INVALID_PARTNER';
  }
  const shares = record.partners.reduce((sum, p) => sum + p.ownershipPercentage, 0);
  if (record.partners.length && Math.abs(shares - 100) > 0.01) return 'INVALID_SHARE_TOTAL';
  return null;
}

/** A positive difference is unexplained net assets; a negative one is an opening deficit.
 * Neither is automatically classified as profit, loss, or new partner capital.
 */
export function openingDifferenceLabel(difference: number): 'unexplained_surplus' | 'opening_deficit' | 'balanced' {
  if (difference > 0.009) return 'unexplained_surplus';
  if (difference < -0.009) return 'opening_deficit';
  return 'balanced';
}
