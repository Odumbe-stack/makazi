import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Banknote,
  Check,
  FileSpreadsheet,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  WorkspaceData,
  adjustOrWaiveRentCharge,
  applyAdvanceCreditToCharges,
  fetchMpesaCallbackDiagnostics,
  recordDepositTransaction,
  recordManualPayment,
  reverseConfirmedPayment,
  reviewDepositDeduction,
} from '../services/rmsService';
import { Deposit, DepositTxType, Payment, RentCharge, Tenancy, UserProfile } from '../types/rms';
import { formatKES, formatPeriodLabel, formatShortDate } from '../lib/currency';
import { ReceiptModal } from './ReceiptModal';
import { TenancyStatementModal } from './TenancyStatementModal';

interface FinanceAndDepositsTabProps {
  profile: UserProfile;
  data: WorkspaceData;
  onRefresh: () => Promise<void>;
}

export const FinanceAndDepositsTab: React.FC<FinanceAndDepositsTabProps> = ({
  profile,
  data,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<'payments' | 'charges' | 'deposits' | 'reconciliation'>('payments');
  const [searchQuery, setSearchQuery] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | 'confirmed' | 'pending' | 'reversed'>('all');
  const [chargeStatusFilter, setChargeStatusFilter] = useState<'all' | 'unpaid' | 'partial' | 'paid' | 'waived'>('all');

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);
  const [statementTenancy, setStatementTenancy] = useState<Tenancy | null>(null);

  // Manual payment modal
  const [showRecordPayment, setShowRecordPayment] = useState(false);
  const [payTenancyId, setPayTenancyId] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'bank'>('cash');
  const [payAmount, setPayAmount] = useState('');
  const [paidByName, setPaidByName] = useState('');
  const [payReference, setPayReference] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));

  // Reversal modal
  const [reversingPayment, setReversingPayment] = useState<Payment | null>(null);
  const [reversalReason, setReversalReason] = useState('');

  // Rent charge adjustment modal
  const [adjustingCharge, setAdjustingCharge] = useState<RentCharge | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustWaive, setAdjustWaive] = useState(false);
  const [adjustReason, setAdjustReason] = useState('');

  // Deposit ledger form
  const [selectedDeposit, setSelectedDeposit] = useState<Deposit | null>(null);
  const [depType, setDepType] = useState<DepositTxType>('deduction');
  const [depAmount, setDepAmount] = useState('');
  const [depMethod, setDepMethod] = useState<'mpesa' | 'bank' | 'cash' | 'internal'>('internal');
  const [depRef, setDepRef] = useState('');
  const [depReason, setDepReason] = useState('');

  // M-Pesa Diagnostics state
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagData, setDiagData] = useState<{
    health: { status: string; darajaMode: string; timestamp: string };
    logs: Array<{
      id: string;
      checkoutRequestId: string;
      mpesaReceiptNumber: string;
      resultCode: number;
      outcome: 'processed' | 'duplicate_ignored' | 'rejected';
      detail: string;
      receivedAt: string;
    }>;
  } | null>(null);

  const loadDiagnostics = useCallback(async () => {
    setDiagLoading(true);
    try {
      const res = await fetchMpesaCallbackDiagnostics();
      setDiagData(res);
    } finally {
      setDiagLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'reconciliation') {
      void loadDiagnostics();
    }
  }, [subTab, loadDiagnostics]);

  const pendingApprovals = data.depositTransactions.filter(
    (tx) => tx.approvalStatus === 'pending_approval'
  );

  const creditEligibleTenancies = data.tenancies.filter((t) => {
    const hasCredit = data.payments.some(
      (p) => p.tenancyId === t.id && p.status === 'confirmed' && p.unallocatedAmount > 0
    );
    const hasOpenCharge = data.rentCharges.some(
      (c) => c.tenancyId === t.id && c.balance > 0 && c.status !== 'waived'
    );
    return hasCredit && hasOpenCharge;
  });

  const selectedPayTenancy = data.tenancies.find((t) => t.id === payTenancyId);
  const selectedPayBalance = selectedPayTenancy
    ? data.rentCharges
        .filter((c) => c.tenancyId === selectedPayTenancy.id)
        .reduce((s, c) => s + c.balance, 0)
    : 0;

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.payments.filter((pmt) => {
      if (paymentStatusFilter !== 'all' && pmt.status !== paymentStatusFilter) return false;
      if (q) {
        const ten = data.tenancies.find((t) => t.id === pmt.tenancyId);
        const hay = `${pmt.receiptNumber} ${pmt.reference} ${pmt.mpesaReceiptNumber || ''} ${pmt.paidByName} ${ten?.unitCode || ''} ${ten?.propertyName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.payments, data.tenancies, searchQuery, paymentStatusFilter]);

  const filteredCharges = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.rentCharges.filter((c) => {
      if (chargeStatusFilter !== 'all' && c.status !== chargeStatusFilter) return false;
      if (q) {
        const ten = data.tenancies.find((t) => t.id === c.tenancyId);
        const hay = `${c.period} ${ten?.unitCode || ''} ${ten?.propertyName || ''} ${ten?.tenantNames.join(' ') || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.rentCharges, data.tenancies, searchQuery, chargeStatusFilter]);

  const handleRecordManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const tenancy = data.tenancies.find((t) => t.id === payTenancyId);
    if (!tenancy) {
      setErrorMsg('Please select a lease.');
      return;
    }
    setErrorMsg(null);
    setFeedback(null);
    try {
      const pmt = await recordManualPayment({
        actor: profile,
        tenancy,
        charges: data.rentCharges,
        existingPayments: data.payments,
        method: payMethod,
        amount: Number(payAmount),
        paidByName: paidByName || tenancy.tenantNames[0],
        reference: payReference,
        receivedAt: payDate,
      });
      setPayAmount('');
      setPaidByName('');
      setPayReference('');
      setShowRecordPayment(false);
      setFeedback(`Payment recorded (${pmt.receiptNumber}) for ${formatKES(pmt.amount)}.`);
      setReceiptPayment(pmt);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record payment.');
    }
  };

  const handleReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingPayment) return;
    setErrorMsg(null);
    try {
      await reverseConfirmedPayment({
        actor: profile,
        payment: reversingPayment,
        allocations: data.allocations,
        charges: data.rentCharges,
        reason: reversalReason,
      });
      setReversingPayment(null);
      setReversalReason('');
      setFeedback('Payment reversed and rent balances updated.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reverse payment.');
    }
  };

  const handleApplyAdvanceCredit = async (tenancy: Tenancy) => {
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await applyAdvanceCreditToCharges({
        actor: profile,
        tenancy,
        payments: data.payments,
        charges: data.rentCharges,
      });
      setFeedback(
        `Applied ${formatKES(res.appliedTotal)} from advance credit toward unpaid rent for ${tenancy.unitCode}.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to apply advance credit.');
    }
  };

  const handleSaveChargeAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingCharge) return;
    setErrorMsg(null);
    try {
      await adjustOrWaiveRentCharge({
        actor: profile,
        charge: adjustingCharge,
        newAmount: Number(adjustAmount) || adjustingCharge.amount,
        waive: adjustWaive,
        reason: adjustReason,
      });
      setAdjustingCharge(null);
      setAdjustReason('');
      setFeedback('Rent bill updated and logged to audit history.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to adjust rent bill.');
    }
  };

  const handleDepositAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeposit) return;
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await recordDepositTransaction({
        actor: profile,
        deposit: selectedDeposit,
        type: depType,
        amount: Number(depAmount),
        reason: depReason,
        method: depMethod,
        reference: depRef,
        requireAdminApproval: data.systemSettings.requireAdminDepositApproval,
      });
      setSelectedDeposit(null);
      setDepAmount('');
      setDepReason('');
      setDepRef('');
      setFeedback(
        res.approvalStatus === 'pending_approval'
          ? 'Proposed deduction sent to an Administrator for approval.'
          : `Deposit ${depType} saved.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save deposit entry.');
    }
  };

  const handleReviewDeduction = async (txId: string, decision: 'approved' | 'rejected') => {
    const tx = data.depositTransactions.find((d) => d.id === txId);
    const dep = tx ? data.deposits.find((d) => d.id === tx.depositId) : undefined;
    if (!tx || !dep) return;
    setErrorMsg(null);
    setFeedback(null);
    try {
      await reviewDepositDeduction({
        actor: profile,
        deposit: dep,
        tx,
        decision,
      });
      setFeedback(
        decision === 'approved'
          ? `Approved ${formatKES(tx.amount)} deduction. Refundable balance updated.`
          : `Declined proposed ${formatKES(tx.amount)} deduction.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to review deposit deduction.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Rent & Deposits</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Track rent payments, adjust monthly bills, manage security deposits, and check M-Pesa callbacks.
          </p>
        </div>

        <button
          type="button"
          disabled={data.tenancies.length === 0}
          onClick={() => {
            setPayTenancyId(data.tenancies.find((t) => t.status === 'active')?.id || data.tenancies[0]?.id || '');
            setShowRecordPayment(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          Record Cash / Bank Payment
        </button>
      </div>

      {/* Sub-view Switcher & Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setSubTab('payments')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'payments' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Payments ({data.payments.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('charges')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'charges' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Monthly Bills ({data.rentCharges.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('deposits')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'deposits' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Security Deposits {pendingApprovals.length > 0 ? `(${pendingApprovals.length} pending)` : ''}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('reconciliation')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'reconciliation' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            M-Pesa Logs
          </button>
        </div>

        {(subTab === 'payments' || subTab === 'charges') && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search unit, tenant, or receipt..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white w-56"
              />
            </div>
            {subTab === 'payments' ? (
              <select
                value={paymentStatusFilter}
                onChange={(e) =>
                  setPaymentStatusFilter(e.target.value as 'all' | 'confirmed' | 'pending' | 'reversed')
                }
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Payments</option>
                <option value="confirmed">Confirmed</option>
                <option value="pending">Pending M-Pesa</option>
                <option value="reversed">Reversed</option>
              </select>
            ) : (
              <select
                value={chargeStatusFilter}
                onChange={(e) =>
                  setChargeStatusFilter(e.target.value as 'all' | 'unpaid' | 'partial' | 'paid' | 'waived')
                }
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Bills</option>
                <option value="unpaid">Unpaid</option>
                <option value="partial">Partially Paid</option>
                <option value="paid">Paid in Full</option>
                <option value="waived">Waived</option>
              </select>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div className="bg-teal-50 border border-teal-200 text-teal-900 text-sm rounded-xl px-5 py-3 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-teal-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-xl px-5 py-3 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: PAYMENTS */}
      {subTab === 'payments' && (
        <div className="space-y-6">
          {creditEligibleTenancies.length > 0 && (
            <div className="bg-teal-50 border border-teal-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-teal-900">
                  Advance Overpayment Credit Ready to Apply
                </p>
                <p className="text-xs text-teal-800">
                  {creditEligibleTenancies.length} lease(s) have extra payment credit that can cover open rent bills right now.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {creditEligibleTenancies.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleApplyAdvanceCredit(t)}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                  >
                    Apply Credit · {t.unitCode}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Payment History & Receipts
              </h2>
              <p className="text-xs text-slate-500">
                Confirmed payments automatically reduce the oldest unpaid rent bill first.
              </p>
            </div>
            {filteredPayments.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Banknote className="w-7 h-7 mx-auto text-slate-400" />
                <p className="text-sm font-medium text-slate-800">No payments found</p>
                <p className="text-xs text-slate-500">
                  Record a cash or bank transfer payment above, or tenants can pay via M-Pesa from their portal.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                      <th className="py-3 px-6 font-medium">Receipt / Reference</th>
                      <th className="py-3 px-4 font-medium">Paid By & Unit</th>
                      <th className="py-3 px-4 font-medium">Method</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium">Date</th>
                      <th className="py-3 px-4 font-medium text-right">Amount</th>
                      <th className="py-3 px-6 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPayments.map((pmt) => {
                      const ten = data.tenancies.find((t) => t.id === pmt.tenancyId);
                      return (
                        <tr key={pmt.id} className="hover:bg-slate-50">
                          <td className="py-3 px-6">
                            <div className="font-mono text-xs font-semibold text-slate-900">
                              {pmt.receiptNumber}
                            </div>
                            <div className="font-mono text-xs text-slate-500">
                              {pmt.mpesaReceiptNumber || pmt.reference}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{pmt.paidByName}</div>
                            <div className="text-xs text-slate-500">
                              {ten ? `${ten.unitCode} · ${ten.propertyName}` : pmt.tenancyId}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs uppercase font-medium text-slate-700">
                            {pmt.method}
                          </td>
                          <td
                            className={`py-3 px-4 text-xs capitalize font-semibold ${
                              pmt.status === 'confirmed'
                                ? 'text-emerald-700'
                                : pmt.status === 'pending'
                                ? 'text-amber-700'
                                : 'text-red-700'
                            }`}
                          >
                            {pmt.status}
                            {pmt.unallocatedAmount > 0 && pmt.status === 'confirmed' && (
                              <span className="block text-[11px] text-teal-700 font-normal">
                                +{formatKES(pmt.unallocatedAmount)} advance credit
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs font-mono text-slate-600">
                            {formatShortDate(pmt.receivedAt)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                            {formatKES(pmt.amount)}
                          </td>
                          <td className="py-3 px-6 text-right">
                            <div className="inline-flex items-center gap-3 text-xs">
                              <button
                                type="button"
                                onClick={() => setReceiptPayment(pmt)}
                                className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                Receipt
                              </button>
                              {ten && (
                                <button
                                  type="button"
                                  onClick={() => setStatementTenancy(ten)}
                                  className="inline-flex items-center gap-1 text-slate-700 hover:underline"
                                >
                                  <FileSpreadsheet className="w-3.5 h-3.5" />
                                  Statement
                                </button>
                              )}
                              {pmt.status === 'confirmed' && (
                                <button
                                  type="button"
                                  onClick={() => setReversingPayment(pmt)}
                                  className="inline-flex items-center gap-1 text-red-700 hover:underline"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  Reverse
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MONTHLY RENT BILLS */}
      {subTab === 'charges' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Monthly Rent Bills
            </h2>
            <p className="text-xs text-slate-500">
              One monthly bill per unit (due on day {data.systemSettings.defaultRentDueDay} by default). Co-tenants pay toward this shared bill.
            </p>
          </div>
          {filteredCharges.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No monthly rent bills found. Use &ldquo;Bill Monthly Rent&rdquo; on the Overview tab to create monthly bills.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-6 font-medium">Month</th>
                    <th className="py-3 px-4 font-medium">Unit & Tenants</th>
                    <th className="py-3 px-4 font-medium">Due Date</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Billed</th>
                    <th className="py-3 px-4 font-medium text-right">Paid</th>
                    <th className="py-3 px-4 font-medium text-right">Balance Due</th>
                    <th className="py-3 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCharges.map((c) => {
                    const ten = data.tenancies.find((t) => t.id === c.tenancyId);
                    return (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="py-3 px-6 font-medium text-slate-900">
                          {formatPeriodLabel(c.period)}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {ten ? `${ten.unitCode} · ${ten.tenantNames.join(', ')}` : c.tenancyId}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600">{c.dueDate}</td>
                        <td
                          className={`py-3 px-4 text-xs capitalize font-semibold ${
                            c.status === 'paid'
                              ? 'text-emerald-700'
                              : c.status === 'waived'
                              ? 'text-slate-500'
                              : c.status === 'partial'
                              ? 'text-amber-700'
                              : 'text-red-700'
                          }`}
                        >
                          {c.status}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatKES(c.amount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-emerald-700 tabular-nums">
                          {formatKES(c.allocatedAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                          {formatKES(c.balance)}
                        </td>
                        <td className="py-3 px-6 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustingCharge(c);
                              setAdjustAmount(String(c.amount));
                              setAdjustWaive(c.status === 'waived');
                              setAdjustReason('');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            Adjust / Waive
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SECURITY DEPOSITS */}
      {subTab === 'deposits' && (
        <div className="space-y-6">
          {pendingApprovals.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-amber-200">
                <h2 className="font-display text-base font-semibold text-amber-950">
                  Deductions Waiting for Admin Approval ({pendingApprovals.length})
                </h2>
                <p className="text-xs text-amber-900">
                  Proposed deductions must be approved by an administrator before reducing the tenant&apos;s refundable deposit.
                </p>
              </div>
              <div className="divide-y divide-amber-200/70">
                {pendingApprovals.map((tx) => (
                  <div key={tx.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-slate-900">
                        {formatKES(tx.amount)} · {tx.reason}
                      </p>
                      <p className="text-xs text-slate-600 font-mono">
                        Lease {tx.tenancyId} · Submitted by {tx.actorName} · Ref {tx.reference}
                      </p>
                    </div>
                    {profile.role === 'admin' ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleReviewDeduction(tx.id, 'approved')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewDeduction(tx.id, 'rejected')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-800 bg-white border border-red-200 hover:bg-red-50 rounded-lg"
                        >
                          <X className="w-3.5 h-3.5" />
                          Decline
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs font-medium text-amber-900">Waiting for Admin</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Security Deposit Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Security deposits are held separately from rent and refunded when a lease ends, minus any approved deductions.
              </p>
            </div>
            {data.deposits.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No security deposits recorded yet. Deposits are automatically set up when a lease is created.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                      <th className="py-3 px-6 font-medium">Unit & Property</th>
                      <th className="py-3 px-4 font-medium text-right">Agreed Deposit</th>
                      <th className="py-3 px-4 font-medium text-right">Received</th>
                      <th className="py-3 px-4 font-medium text-right">Deductions</th>
                      <th className="py-3 px-4 font-medium text-right">Refunded</th>
                      <th className="py-3 px-4 font-medium text-right">Refundable Left</th>
                      <th className="py-3 px-6 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.deposits.map((dep) => {
                      const ten = data.tenancies.find((t) => t.id === dep.tenancyId);
                      return (
                        <tr key={dep.id} className="hover:bg-slate-50">
                          <td className="py-3 px-6">
                            <div className="font-medium text-slate-900">
                              {ten ? `${ten.unitCode} · ${ten.propertyName}` : dep.tenancyId}
                            </div>
                            <div className="text-xs text-slate-500 capitalize">{dep.status.replace('_', ' ')}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {formatKES(dep.requiredAmount)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {formatKES(dep.receivedAmount)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-amber-700 tabular-nums">
                            {formatKES(dep.deductedAmount)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-slate-600 tabular-nums">
                            {formatKES(dep.refundedAmount)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatKES(dep.refundableBalance)}
                          </td>
                          <td className="py-3 px-6 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDeposit(dep);
                                setDepType(dep.receivedAmount === 0 ? 'receipt' : 'deduction');
                              }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Add Entry
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {data.depositTransactions.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Deposit Activity Log
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                      <th className="py-3 px-6 font-medium">Entry Type</th>
                      <th className="py-3 px-4 font-medium">Reason</th>
                      <th className="py-3 px-4 font-medium">Method & Ref</th>
                      <th className="py-3 px-4 font-medium">Approval</th>
                      <th className="py-3 px-4 font-medium">Entered By</th>
                      <th className="py-3 px-6 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.depositTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50">
                        <td className="py-3 px-6 text-xs uppercase font-semibold text-slate-700">
                          {tx.type}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{tx.reason}</td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600">
                          {tx.method.toUpperCase()} · {tx.reference}
                        </td>
                        <td className="py-3 px-4 text-xs capitalize text-slate-600">
                          {(tx.approvalStatus || 'approved').replace('_', ' ')}
                          {tx.approvedBy ? ` · ${tx.approvedBy}` : ''}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{tx.actorName}</td>
                        <td className="py-3 px-6 text-right font-mono font-semibold tabular-nums">
                          {formatKES(tx.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: M-PESA CALLBACK LOGS */}
      {subTab === 'reconciliation' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                M-Pesa Callback Reconciliation
              </h2>
              <p className="text-xs text-slate-500">
                Connection mode:{' '}
                <span className="font-mono font-semibold text-slate-800 uppercase">
                  {diagData?.health.darajaMode || 'checking...'}
                </span>{' '}
                · Duplicate or invalid callbacks are automatically blocked here.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadDiagnostics()}
              disabled={diagLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${diagLoading ? 'animate-spin' : ''}`} />
              Refresh Logs
            </button>
          </div>
          {!diagData || diagData.logs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              <Activity className="w-7 h-7 mx-auto mb-2 text-slate-400" />
              No M-Pesa callbacks received in this server session yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-6 font-medium">Time</th>
                    <th className="py-3 px-4 font-medium">Request ID</th>
                    <th className="py-3 px-4 font-medium">M-Pesa Receipt</th>
                    <th className="py-3 px-4 font-medium">Result</th>
                    <th className="py-3 px-6 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {diagData.logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6 font-mono text-xs text-slate-500">
                        {formatShortDate(log.receivedAt)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">
                        {log.checkoutRequestId}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-900">
                        {log.mpesaReceiptNumber || '—'}
                      </td>
                      <td
                        className={`py-3 px-4 text-xs font-semibold uppercase ${
                          log.outcome === 'processed'
                            ? 'text-emerald-700'
                            : log.outcome === 'duplicate_ignored'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }`}
                      >
                        {log.outcome.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-6 text-xs text-slate-700">{log.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Record Cash / Bank Payment */}
      {showRecordPayment && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleRecordManual}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-lg my-8"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Record Cash or Bank Payment
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically applies to the oldest unpaid rent month first and issues a printable receipt.
                </p>
              </div>
              <button type="button" onClick={() => setShowRecordPayment(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lease / Unit</label>
                <select
                  required
                  value={payTenancyId}
                  onChange={(e) => setPayTenancyId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select lease...</option>
                  {data.tenancies.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.unitCode} · {t.propertyName} ({t.tenantNames.join(', ')})
                    </option>
                  ))}
                </select>
                {selectedPayTenancy && (
                  <div className="flex items-center justify-between text-xs mt-1.5 px-2.5 py-1.5 rounded bg-slate-50 text-slate-600">
                    <span>
                      Current unpaid balance:{' '}
                      <strong className="font-mono text-slate-900">{formatKES(selectedPayBalance)}</strong>
                    </span>
                    {selectedPayBalance > 0 && (
                      <button
                        type="button"
                        onClick={() => setPayAmount(String(selectedPayBalance))}
                        className="text-teal-700 font-medium hover:underline"
                      >
                        Use full balance
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as 'cash' | 'bank')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="cash">Cash</option>
                    <option value="bank">Bank Transfer / EFT</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Amount (KES)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="e.g. 12000"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Receipt / Bank Reference</label>
                  <input
                    type="text"
                    required
                    value={payReference}
                    onChange={(e) => setPayReference(e.target.value)}
                    placeholder="e.g. BANK-89412"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date Received</label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Paid By (Optional)</label>
                <input
                  type="text"
                  value={paidByName}
                  onChange={(e) => setPaidByName(e.target.value)}
                  placeholder={selectedPayTenancy?.tenantNames[0] || 'Tenant or payer name'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowRecordPayment(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Save Payment & Issue Receipt
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Payment Reversal Modal */}
      {reversingPayment && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleReversePayment}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Reverse Payment {reversingPayment.receiptNumber}
            </h3>
            <p className="text-xs text-slate-600">
              For financial accuracy, payments are reversed rather than deleted. Reversing{' '}
              {formatKES(reversingPayment.amount)} restores the affected rent balance.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Reversal</label>
              <textarea
                required
                rows={3}
                value={reversalReason}
                onChange={(e) => setReversalReason(e.target.value)}
                placeholder="e.g. Duplicate bank entry or bounced cheque"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setReversingPayment(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg"
              >
                Reverse Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rent Charge Adjustment / Waiver Modal */}
      {adjustingCharge && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveChargeAdjustment}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Adjust Rent Bill ({formatPeriodLabel(adjustingCharge.period)})
            </h3>
            <p className="text-xs text-slate-600">
              Already paid toward this bill:{' '}
              <span className="font-mono font-semibold">{formatKES(adjustingCharge.allocatedAmount)}</span>.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">New Bill Amount (KES)</label>
              <input
                type="number"
                required
                min={adjustingCharge.allocatedAmount}
                disabled={adjustWaive}
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono disabled:bg-slate-100"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={adjustWaive}
                onChange={(e) => setAdjustWaive(e.target.checked)}
                className="rounded border-slate-300"
              />
              Waive the remaining unpaid balance on this bill
            </label>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Adjustment</label>
              <textarea
                required
                rows={2}
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Prorated mid-month move-in credit"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setAdjustingCharge(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Save Adjustment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Deposit Entry Modal */}
      {selectedDeposit && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleDepositAction}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Record Deposit Entry
            </h3>
            <p className="text-xs text-slate-600">
              Refundable deposit left:{' '}
              <span className="font-mono font-semibold text-slate-900">
                {formatKES(selectedDeposit.refundableBalance)}
              </span>
              {depType === 'deduction' &&
                data.systemSettings.requireAdminDepositApproval &&
                profile.role !== 'admin' && (
                  <span className="block text-amber-800 mt-1">
                    Note: Deductions submitted by a Property Manager wait for Administrator approval before deducting.
                  </span>
                )}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                <select
                  value={depType}
                  onChange={(e) => setDepType(e.target.value as DepositTxType)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="receipt">Deposit Received</option>
                  <option value="deduction">Exit Deduction</option>
                  <option value="refund">Deposit Refunded</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Amount (KES)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={depAmount}
                  onChange={(e) => setDepAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Method</label>
                <select
                  value={depMethod}
                  onChange={(e) => setDepMethod(e.target.value as 'mpesa' | 'bank' | 'cash' | 'internal')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="internal">Internal Deduction</option>
                  <option value="mpesa">M-Pesa</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="cash">Cash</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reference</label>
                <input
                  type="text"
                  required
                  value={depRef}
                  onChange={(e) => setDepRef(e.target.value)}
                  placeholder="DEP-001"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason / Inspection Notes</label>
              <textarea
                required
                rows={2}
                value={depReason}
                onChange={(e) => setDepReason(e.target.value)}
                placeholder="e.g. Repainting wall damage noted at move-out inspection"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSelectedDeposit(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Save Entry
              </button>
            </div>
          </form>
        </div>
      )}

      {receiptPayment && (
        <ReceiptModal
          payment={receiptPayment}
          tenancy={data.tenancies.find((t) => t.id === receiptPayment.tenancyId)}
          allocations={data.allocations}
          charges={data.rentCharges}
          onClose={() => setReceiptPayment(null)}
        />
      )}

      {statementTenancy && (
        <TenancyStatementModal
          tenancy={statementTenancy}
          charges={data.rentCharges}
          payments={data.payments}
          allocations={data.allocations}
          deposit={data.deposits.find((d) => d.tenancyId === statementTenancy.id)}
          onClose={() => setStatementTenancy(null)}
        />
      )}
    </div>
  );
};
