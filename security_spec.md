# Security Specification & Payload-First TDD (Rental Management System)

## 1. Data Invariants
1. **Identity Integrity**: No user may self-assign `admin`, `manager`, or `maintenance` roles during profile creation or update; non-admin users may only register with `role: "tenant"` and empty `assignedPropertyIds`.
2. **Manager Property Scoping (BR-016)**: A Property Manager may only read or mutate `units`, `tenants`, `tenancies`, `rent_charges`, `payments`, `deposits`, `maintenance_requests`, and `enquiries` belonging to properties listed in their server-stored `assignedPropertyIds`.
3. **Public Listing Isolation (Appendix B)**: Unauthenticated public visitors may only read `units` where `isPublished == true && occupancyStatus == 'vacant'`, and may only create `enquiries` with `status == 'new'`.
4. **M-Pesa Pending Payment Integrity (BR-011 / Appendix B)**: Tenants initiating M-Pesa STK Push may only create payments with `status == 'pending'` and `allocatedAmount == 0`. Confirmed payments cannot be reverted to pending or double-credited.
5. **Financial Immutability (BR-017)**: `audit_logs` and `deposit_transactions` are strictly append-only (`update` and `delete` denied).
6. **PII Isolation**: Co-tenants share a `tenancy` and `rent_charges`, but cannot read another tenant's private `tenants` document or another user's `users` document.
7. **Server Timestamps & Bounded Payloads**: Every `create` and `update` enforces `request.time` timestamps and strict string/array size limits.

## 2. The "Dirty Dozen" Attack Payloads
1. **Privilege Escalation on Signup**: Tenant creates `/users/{uid}` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
2. **Shadow Field Injection on User Profile**: User updates `/users/{uid}` adding `isAdmin: true`. Expected: `PERMISSION_DENIED`.
3. **Cross-Property Manager Read**: Manager assigned to `prop-a` queries `/tenancies` for `prop-b`. Expected: `PERMISSION_DENIED`.
4. **Occupied Unit Exposure**: Public visitor queries `/units` where `occupancyStatus == "occupied"`. Expected: `PERMISSION_DENIED`.
5. **Fake M-Pesa Self-Confirmation**: Tenant creates `/payments/{id}` with `method: "mpesa", status: "confirmed"`. Expected: `PERMISSION_DENIED`.
6. **Double Credit Replay**: Tenant updates already-`confirmed` `/payments/{id}` back to `pending` or mutates `amount`. Expected: `PERMISSION_DENIED`.
7. **Other Tenant PII Scrape**: Co-tenant reads `/tenants/{otherTenantId}` belonging to a co-tenant. Expected: `PERMISSION_DENIED`.
8. **Public Enquiry Scraping**: Unauthenticated visitor lists `/enquiries`. Expected: `PERMISSION_DENIED`.
9. **Audit Log Tampering**: Manager attempts to delete or update `/audit_logs/{id}`. Expected: `PERMISSION_DENIED`.
10. **Deposit Deduction Forgery**: Tenant creates `/deposit_transactions/{id}` with `type: "refund"`. Expected: `PERMISSION_DENIED`.
11. **ID Poisoning**: User writes `/units/{2000_char_id}` exceeding 128 chars. Expected: `PERMISSION_DENIED`.
12. **Client Timestamp Spoofing**: User creates `/audit_logs/{id}` with backdated `createdAt`. Expected: `PERMISSION_DENIED`.
