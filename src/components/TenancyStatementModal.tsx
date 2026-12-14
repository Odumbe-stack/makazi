import React from 'react';
import { Download, FileText, Printer, X } from 'lucide-react';
import { Deposit, Payment, PaymentAllocation, RentCharge, Tenancy } from '../types/rms';
import { downloadCsv, formatKES, formatPeriodLabel, formatShortDate, isSafeAssetUrl } from '../lib/currency';

interface TenancyStatementModalProps {
  tenancy: Tenancy;
  charges: RentCharge[];
  payments: Payment[];
  allocations: PaymentAllocation[];
  deposit?: Deposit;
  onClose: () => void;
}

interface StatementRow {
  id: string;
  date: string;
  type: 'Rent Charge' | 'Payment' | 'Reversed Payment';
  description: string;
  reference: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export const TenancyStatementModal: React.FC<TenancyStatementModalProps> = ({
  tenancy,
  charges,
  payments,
  allocations,
  deposit,
  onClose,
}) => {
  const tenancyCharges = charges.filter((c) => c.tenancyId === tenancy.id);
  const tenancyPayments = payments.filter((p) => p.tenancyId === tenancy.id);
  const tenancyAllocs = allocations.filter((a) => a.tenancyId === tenancy.id);

  type RawEntry = {
    id: string;
    sortDate: string;
    orderWeight: number;
    type: StatementRow['type'];
    description: string;
    reference: string;
    debit: number;
    credit: number;
  };

  const rawEntries: RawEntry[] = [];

  for (const ch of tenancyCharges) {
    rawEntries.push({
      id: `CHG-${ch.id}`,
      sortDate: ch.dueDate,
      orderWeight: 1,
      type: 'Rent Charge',
      description: `${formatPeriodLabel(ch.period)} monthly rent (${ch.status})`,
      reference: ch.id,
      debit: ch.status === 'waived' ? 0 : ch.amount,
      credit: 0,
    });
  }

  for (const pmt of tenancyPayments) {
    if (pmt.status !== 'confirmed' && pmt.status !== 'reversed') continue;
    const dateKey = pmt.receivedAt.slice(0, 10);
    if (pmt.status === 'confirmed') {
      rawEntries.push({
        id: `PMT-${pmt.id}`,
        sortDate: dateKey,
        orderWeight: 2,
        type: 'Payment',
        description: `${pmt.method.toUpperCase()} payment by ${pmt.paidByName}`,
        reference: pmt.mpesaReceiptNumber || pmt.receiptNumber,
        debit: 0,
        credit: pmt.amount,
      });
    } else {
      rawEntries.push({
        id: `REV-${pmt.id}`,
        sortDate: dateKey,
        orderWeight: 3,
        type: 'Reversed Payment',
        description: `Reversed ${pmt.method.toUpperCase()} (${pmt.reversalReason || 'Adjustment'})`,
        reference: pmt.receiptNumber,
        debit: 0,
        credit: 0,
      });
    }
  }

  rawEntries.sort((a, b) => {
    const cmp = a.sortDate.localeCompare(b.sortDate);
    return cmp !== 0 ? cmp : a.orderWeight - b.orderWeight;
  });

  let running = 0;
  const rows: StatementRow[] = rawEntries.map((entry) => {
    running += entry.debit - entry.credit;
    return {
      id: entry.id,
      date: entry.sortDate,
      type: entry.type,
      description: entry.description,
      reference: entry.reference,
      debit: entry.debit,
      credit: entry.credit,
      runningBalance: running,
    };
  });

  const totalBilled = tenancyCharges.reduce((s, c) => s + (c.status === 'waived' ? 0 : c.amount), 0);
  const totalConfirmedPaid = tenancyPayments
    .filter((p) => p.status === 'confirmed')
    .reduce((s, p) => s + p.amount, 0);
  const totalUnallocatedCredit = tenancyPayments
    .filter((p) => p.status === 'confirmed')
    .reduce((s, p) => s + p.unallocatedAmount, 0);
  const openChargeBalance = tenancyCharges.reduce((s, c) => s + c.balance, 0);

  const handleExportCsv = () => {
    downloadCsv(
      `statement-${tenancy.unitCode}-${tenancy.id}.csv`,
      ['Date', 'Entry Type', 'Description', 'Reference', 'Debit (KES)', 'Credit (KES)', 'Running Balance (KES)'],
      rows.map((r) => [r.date, r.type, r.description, r.reference, r.debit, r.credit, r.runningBalance])
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full overflow-hidden shadow-lg my-8">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 no-print">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Lease Financial Statement
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Statement
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close statement"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <p className="font-display text-xl font-bold text-slate-900">
                Makazi Rental Management System
              </p>
              <p className="text-sm text-slate-600 mt-1">
                {tenancy.propertyName} · Unit {tenancy.unitCode}
                {tenancy.buildingName ? ` (${tenancy.buildingName})` : ''}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Joint Tenants: <span className="font-medium text-slate-800">{tenancy.tenantNames.join(' · ')}</span>
              </p>
            </div>
            <div className="text-left sm:text-right text-xs space-y-1">
              <p className="font-mono font-semibold text-slate-900">Tenancy ID: {tenancy.id}</p>
              <p className="text-slate-600">
                Term: {tenancy.startDate} → {tenancy.endDate || 'Ongoing'}
              </p>
              <p className="text-slate-600">
                Agreed Rent: <span className="font-mono font-semibold">{formatKES(tenancy.agreedRent)}</span>/mo · Due Day {tenancy.rentDueDay}
              </p>
              {tenancy.agreementDocUrl && isSafeAssetUrl(tenancy.agreementDocUrl) && (
                <a
                  href={tenancy.agreementDocUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                >
                  <FileText className="w-3.5 h-3.5" />
                  View Signed Agreement
                </a>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-b border-slate-200 pb-5">
            <div>
              <p className="text-xs text-slate-500">Total Rent Billed</p>
              <p className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
                {formatKES(totalBilled)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Confirmed Receipts</p>
              <p className="font-mono text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                {formatKES(totalConfirmedPaid)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Open Arrears / Credit</p>
              <p
                className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
                  openChargeBalance > 0 ? 'text-red-700' : 'text-teal-700'
                }`}
              >
                {openChargeBalance > 0
                  ? formatKES(openChargeBalance)
                  : totalUnallocatedCredit > 0
                  ? `${formatKES(totalUnallocatedCredit)} CR`
                  : formatKES(0)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Deposit Held (Separate)</p>
              <p className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
                {formatKES(deposit?.refundableBalance ?? 0)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Description</th>
                  <th className="py-2.5 px-4 font-medium">Reference</th>
                  <th className="py-2.5 px-4 font-medium text-right">Debit</th>
                  <th className="py-2.5 px-4 font-medium text-right">Credit</th>
                  <th className="py-2.5 px-4 font-medium text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-xs text-slate-500">
                      No charges or confirmed payments recorded for this tenancy yet.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{formatShortDate(r.date)}</td>
                      <td className="py-2.5 px-4 text-xs font-medium text-slate-800">{r.type}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">{r.description}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{r.reference}</td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">
                        {r.debit > 0 ? formatKES(r.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs text-emerald-700 tabular-nums">
                        {r.credit > 0 ? formatKES(r.credit) : '—'}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono text-xs font-semibold tabular-nums ${
                          r.runningBalance > 0 ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {r.runningBalance < 0
                          ? `${formatKES(Math.abs(r.runningBalance))} CR`
                          : formatKES(r.runningBalance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
            <span>Allocations recorded: {tenancyAllocs.length}</span>
            <span>Security deposits are accounted for separately from monthly rent.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
