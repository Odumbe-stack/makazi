import React from 'react';
import { Printer, X } from 'lucide-react';
import { Payment, PaymentAllocation, RentCharge, Tenancy } from '../types/rms';
import { formatKES, formatPeriodLabel, formatShortDate } from '../lib/currency';

interface ReceiptModalProps {
  payment: Payment;
  tenancy?: Tenancy;
  allocations: PaymentAllocation[];
  charges: RentCharge[];
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  payment,
  tenancy,
  allocations,
  charges,
  onClose,
}) => {
  const paymentAllocs = allocations.filter((a) => a.paymentId === payment.id);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full overflow-hidden shadow-lg">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between no-print">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Official Payment Receipt
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Receipt
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-8 space-y-6">
          <div className="flex items-start justify-between border-b border-slate-200 pb-5">
            <div>
              <p className="font-display text-xl font-bold text-slate-900">Makazi Rental Management</p>
              <p className="text-xs text-slate-500 mt-1">
                {tenancy?.propertyName || payment.propertyId} · Unit {tenancy?.unitCode || payment.unitId}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Receipt Number</p>
              <p className="font-mono text-sm font-semibold text-slate-900">{payment.receiptNumber}</p>
              <p className="text-xs text-slate-500 mt-1">Status: {payment.status.toUpperCase()}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Paid By</p>
              <p className="font-medium text-slate-900">{payment.paidByName}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Date Received</p>
              <p className="font-medium text-slate-900">{formatShortDate(payment.receivedAt)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Payment Method</p>
              <p className="font-medium text-slate-900 uppercase">{payment.method}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">External / Transaction Ref</p>
              <p className="font-mono text-xs font-medium text-slate-900">
                {payment.mpesaReceiptNumber || payment.reference}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Lease Account</p>
              <p className="font-medium text-slate-900">Shared Unit Balance ({payment.tenancyId})</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Recorded By</p>
              <p className="font-medium text-slate-900">{payment.recordedByName}</p>
            </div>
          </div>

          <div className="border-t border-b border-slate-200 py-4">
            <p className="text-xs font-semibold text-slate-700 mb-3">Rent Charge Allocations</p>
            {paymentAllocs.length === 0 ? (
              <p className="text-xs text-slate-500">
                {payment.status === 'pending'
                  ? 'Pending payment confirmation — not yet allocated to rent charges.'
                  : `Retained as unallocated advance tenancy credit (${formatKES(payment.unallocatedAmount)}).`}
              </p>
            ) : (
              <div className="space-y-2">
                {paymentAllocs.map((alloc) => {
                  const charge = charges.find((c) => c.id === alloc.rentChargeId);
                  return (
                    <div key={alloc.id} className="flex items-center justify-between text-sm">
                      <span className="text-slate-700">
                        Rent Period: {charge ? formatPeriodLabel(charge.period) : alloc.rentChargeId}
                      </span>
                      <span className="font-mono font-medium text-slate-900 tabular-nums">
                        {formatKES(alloc.allocatedAmount)}
                      </span>
                    </div>
                  );
                })}
                {payment.unallocatedAmount > 0 && (
                  <div className="flex items-center justify-between text-sm text-teal-700 pt-1">
                    <span>Advance Credit Carried Forward</span>
                    <span className="font-mono font-medium tabular-nums">
                      {formatKES(payment.unallocatedAmount)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">Total Amount</span>
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatKES(payment.amount)}
            </span>
          </div>

          {payment.status === 'reversed' && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-700">
              Payment Reversed: {payment.reversalReason}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
