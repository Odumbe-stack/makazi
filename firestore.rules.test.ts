// Security rules verification matrix aligned with security_spec.md
// Covers the Dirty Dozen attack payloads against firestore.rules.

export const DIRTY_DOZEN_CASES = [
  { id: 'DD-01', name: 'Privilege escalation on signup (role: admin)', collection: 'users', expected: 'PERMISSION_DENIED' },
  { id: 'DD-02', name: 'Shadow field injection on user update', collection: 'users', expected: 'PERMISSION_DENIED' },
  { id: 'DD-03', name: 'Cross-property manager access to unassigned property', collection: 'tenancies', expected: 'PERMISSION_DENIED' },
  { id: 'DD-04', name: 'Public visitor querying occupied or unpublished unit', collection: 'units', expected: 'PERMISSION_DENIED' },
  { id: 'DD-05', name: 'Tenant self-confirming M-Pesa payment on create', collection: 'payments', expected: 'PERMISSION_DENIED' },
  { id: 'DD-06', name: 'Modifying confirmed payment amount or status', collection: 'payments', expected: 'PERMISSION_DENIED' },
  { id: 'DD-07', name: 'Co-tenant reading private tenant identification record', collection: 'tenants', expected: 'PERMISSION_DENIED' },
  { id: 'DD-08', name: 'Public visitor listing enquiries', collection: 'enquiries', expected: 'PERMISSION_DENIED' },
  { id: 'DD-09', name: 'Deleting or updating immutable audit logs', collection: 'audit_logs', expected: 'PERMISSION_DENIED' },
  { id: 'DD-10', name: 'Tenant forging deposit refund transaction', collection: 'deposit_transactions', expected: 'PERMISSION_DENIED' },
  { id: 'DD-11', name: 'Oversized document ID poisoning (>128 chars)', collection: 'units', expected: 'PERMISSION_DENIED' },
  { id: 'DD-12', name: 'Client-spoofed timestamp on audit log creation', collection: 'audit_logs', expected: 'PERMISSION_DENIED' },
] as const;
