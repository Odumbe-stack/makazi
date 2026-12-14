export type UserRole = 'admin' | 'manager' | 'tenant' | 'maintenance';
export type AccountStatus = 'active' | 'suspended';

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  status: AccountStatus;
  assignedPropertyIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Property {
  id: string;
  name: string;
  propertyCode: string;
  location: string;
  address: string;
  description: string;
  contactPhone: string;
  contactEmail: string;
  imageUrl: string;
  documentUrl?: string;
  status: 'active' | 'inactive';
  isPublished: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Building {
  id: string;
  propertyId: string;
  name: string;
  buildingCode: string;
  floors: number;
  createdAt?: unknown;
}

export type UnitCategory = string;

export const DEFAULT_UNIT_CATEGORIES: string[] = [
  'Single Room',
  'Bedsitter',
  '1 Bedroom',
  '2 Bedroom',
  '3 Bedroom',
  'Commercial',
];

export type OccupancyStatus = 'vacant' | 'occupied' | 'reserved' | 'maintenance';

export interface Unit {
  id: string;
  propertyId: string;
  propertyName: string;
  propertyLocation: string;
  buildingId: string;
  buildingName: string;
  unitCode: string;
  title: string;
  category: UnitCategory;
  defaultRent: number;
  depositPolicyMonths: number;
  description: string;
  imageUrl: string;
  occupancyStatus: OccupancyStatus;
  isPublished: boolean;
  activeTenancyId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PropertyManagerAssignment {
  id: string;
  propertyId: string;
  propertyName: string;
  userId: string;
  managerName: string;
  managerEmail: string;
  status: 'active' | 'ended';
  assignedBy: string;
  assignedAt?: unknown;
  endedAt: string;
}

export interface TenantProfile {
  id: string;
  userId: string;
  propertyId: string;
  fullName: string;
  email: string;
  phone: string;
  identificationRef: string;
  emergencyContact: string;
  status: 'active' | 'inactive';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TenancyStatus = 'pending' | 'active' | 'ended' | 'terminated';

export interface Tenancy {
  id: string;
  propertyId: string;
  propertyName: string;
  unitId: string;
  unitCode: string;
  buildingName: string;
  startDate: string;
  endDate: string;
  agreedRent: number;
  rentDueDay: number;
  depositAmount: number;
  balanceModel: 'JOINT';
  status: TenancyStatus;
  tenantIds: string[];
  linkedUserIds: string[];
  tenantNames: string[];
  termsNotes: string;
  agreementDocUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type RentChargeStatus = 'unpaid' | 'partial' | 'paid' | 'waived';

export interface RentCharge {
  id: string;
  tenancyId: string;
  propertyId: string;
  unitId: string;
  period: string;
  dueDate: string;
  amount: number;
  allocatedAmount: number;
  balance: number;
  status: RentChargeStatus;
  linkedUserIds: string[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PaymentMethod = 'mpesa' | 'cash' | 'bank' | 'reversal';
export type PaymentStatus = 'pending' | 'confirmed' | 'failed' | 'cancelled' | 'reversed';

export interface Payment {
  id: string;
  tenancyId: string;
  propertyId: string;
  unitId: string;
  paidByName: string;
  amount: number;
  allocatedAmount: number;
  unallocatedAmount: number;
  method: PaymentMethod;
  status: PaymentStatus;
  reference: string;
  checkoutRequestId: string;
  mpesaReceiptNumber: string;
  phoneNumber: string;
  receiptNumber: string;
  recordedBy: string;
  recordedByName: string;
  reversalReason: string;
  linkedUserIds: string[];
  receivedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentAllocation {
  id: string;
  paymentId: string;
  rentChargeId: string;
  tenancyId: string;
  propertyId: string;
  allocatedAmount: number;
  linkedUserIds: string[];
  createdAt?: unknown;
}

export interface Deposit {
  id: string;
  tenancyId: string;
  propertyId: string;
  unitId: string;
  requiredAmount: number;
  receivedAmount: number;
  deductedAmount: number;
  refundedAmount: number;
  refundableBalance: number;
  status: 'pending' | 'held' | 'partially_refunded' | 'refunded';
  linkedUserIds: string[];
  updatedAt?: unknown;
}

export type DepositTxType = 'receipt' | 'deduction' | 'refund' | 'adjustment';
export type DepositApprovalStatus = 'approved' | 'pending_approval' | 'rejected';

export interface DepositTransaction {
  id: string;
  depositId: string;
  tenancyId: string;
  propertyId: string;
  type: DepositTxType;
  amount: number;
  reason: string;
  method: 'mpesa' | 'bank' | 'cash' | 'internal';
  reference: string;
  actorId: string;
  actorName: string;
  approvalStatus?: DepositApprovalStatus;
  approvedBy?: string;
  linkedUserIds: string[];
  createdAt?: unknown;
}

export type MaintenancePriority = 'low' | 'medium' | 'high' | 'urgent';
export type MaintenanceStatus = 'submitted' | 'assigned' | 'in_progress' | 'resolved' | 'closed';

export interface MaintenanceRequest {
  id: string;
  propertyId: string;
  propertyName: string;
  unitId: string;
  unitCode: string;
  tenancyId: string;
  submittedByUid: string;
  submittedByName: string;
  title: string;
  description: string;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  assignedToUid: string;
  assignedToName: string;
  resolutionNotes: string;
  evidenceUrl?: string;
  linkedUserIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type EnquiryStatus = 'new' | 'contacted' | 'scheduled' | 'closed';

export interface Enquiry {
  id: string;
  propertyId: string;
  propertyName: string;
  unitId: string;
  unitCode: string;
  visitorName: string;
  visitorContact: string;
  message: string;
  status: EnquiryStatus;
  responseNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type NotificationType =
  | 'rent_upcoming'
  | 'rent_due'
  | 'rent_overdue'
  | 'payment_confirmed'
  | 'maintenance_update';

export interface NotificationItem {
  id: string;
  recipientUid: string;
  recipientName: string;
  propertyId: string;
  tenancyId: string;
  channel: 'in_app' | 'sms' | 'email';
  type: NotificationType;
  title: string;
  message: string;
  status: 'queued' | 'sent' | 'read' | 'failed';
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  propertyId: string;
  summary: string;
  createdAt?: unknown;
}

export interface SystemSettings {
  id: string;
  defaultRentDueDay: number;
  depositMonths: number;
  reminderDaysBefore: number;
  reminderDaysAfter: number[];
  overpaymentPolicy: 'retain_advance_credit' | 'manual_refund';
  requireAdminDepositApproval: boolean;
  unitCategories: string[];
  retentionMonths: number;
  privacyContactEmail: string;
  updatedBy: string;
  updatedAt?: unknown;
}

