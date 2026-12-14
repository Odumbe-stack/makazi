import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { currentRentPeriod, slugId } from '../lib/currency';
import {
  AuditLog,
  Building,
  DEFAULT_UNIT_CATEGORIES,
  Deposit,
  DepositTransaction,
  DepositTxType,
  Enquiry,
  EnquiryStatus,
  MaintenancePriority,
  MaintenanceRequest,
  MaintenanceStatus,
  NotificationItem,
  NotificationType,
  Payment,
  PaymentAllocation,
  Property,
  PropertyManagerAssignment,
  RentCharge,
  SystemSettings,
  Tenancy,
  TenancyStatus,
  TenantProfile,
  Unit,
  UnitCategory,
  UserProfile,
  UserRole,
} from '../types/rms';

const ADMIN_EMAIL = 'fredrickodumbe717@gmail.com';

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  id: 'global',
  defaultRentDueDay: 1,
  depositMonths: 1,
  reminderDaysBefore: 3,
  reminderDaysAfter: [3, 7],
  overpaymentPolicy: 'retain_advance_credit',
  requireAdminDepositApproval: true,
  unitCategories: DEFAULT_UNIT_CATEGORIES,
  retentionMonths: 84,
  privacyContactEmail: 'privacy@makazi.co.ke',
  updatedBy: 'system',
};

async function writeAudit(params: {
  actor: UserProfile;
  action: string;
  entityType: string;
  entityId: string;
  propertyId: string;
  summary: string;
}) {
  const id = slugId('AUD');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      id,
      actorUid: params.actor.uid,
      actorName: params.actor.fullName,
      actorRole: params.actor.role,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      propertyId: params.propertyId,
      summary: params.summary.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `audit_logs/${id}`);
  }
}

export async function syncCurrentUser(firebaseUser: User): Promise<UserProfile> {
  const path = `users/${firebaseUser.uid}`;
  const ref = doc(db, 'users', firebaseUser.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      return data;
    }
    const isAdminEmail = (firebaseUser.email || '').toLowerCase() === ADMIN_EMAIL;
    const newProfile: UserProfile = {
      uid: firebaseUser.uid,
      fullName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'RMS User',
      email: firebaseUser.email || '',
      phone: firebaseUser.phoneNumber || '',
      role: isAdminEmail ? 'admin' : 'tenant',
      status: 'active',
      assignedPropertyIds: [],
    };
    await setDoc(ref, {
      ...newProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newProfile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// =============================================================================
// Public Listings & Enquiries (Unauthenticated Safe)
// =============================================================================
export async function fetchPublicVacantListings(): Promise<Unit[]> {
  try {
    const q = query(
      collection(db, 'units'),
      where('isPublished', '==', true),
      where('occupancyStatus', '==', 'vacant'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Unit);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'units');
  }
}

export async function submitPublicEnquiry(input: {
  unit: Unit;
  visitorName: string;
  visitorContact: string;
  message: string;
}): Promise<string> {
  const id = slugId('ENQ');
  try {
    await setDoc(doc(db, 'enquiries', id), {
      id,
      propertyId: input.unit.propertyId,
      propertyName: input.unit.propertyName,
      unitId: input.unit.id,
      unitCode: input.unit.unitCode,
      visitorName: input.visitorName.trim().slice(0, 120),
      visitorContact: input.visitorContact.trim().slice(0, 160),
      message: input.message.trim().slice(0, 1500),
      status: 'new',
      responseNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `enquiries/${id}`);
  }
}

// =============================================================================
// Role-Scoped Data Loading
// =============================================================================
export interface WorkspaceData {
  users: UserProfile[];
  properties: Property[];
  buildings: Building[];
  units: Unit[];
  managerAssignments: PropertyManagerAssignment[];
  tenants: TenantProfile[];
  tenancies: Tenancy[];
  rentCharges: RentCharge[];
  payments: Payment[];
  allocations: PaymentAllocation[];
  deposits: Deposit[];
  depositTransactions: DepositTransaction[];
  maintenanceRequests: MaintenanceRequest[];
  enquiries: Enquiry[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  systemSettings: SystemSettings;
}

export async function loadSystemSettings(): Promise<SystemSettings> {
  try {
    const snap = await getDoc(doc(db, 'system_settings', 'global'));
    if (snap.exists()) {
      return { ...DEFAULT_SYSTEM_SETTINGS, ...(snap.data() as Partial<SystemSettings>) };
    }
  } catch {
    // Fallback gracefully if not yet configured
  }
  return DEFAULT_SYSTEM_SETTINGS;
}

export async function saveSystemSettings(params: {
  actor: UserProfile;
  settings: Omit<SystemSettings, 'id' | 'updatedBy' | 'updatedAt'>;
}): Promise<SystemSettings> {
  const payload: SystemSettings = {
    id: 'global',
    defaultRentDueDay: Math.min(28, Math.max(1, Math.round(params.settings.defaultRentDueDay))),
    depositMonths: Math.min(6, Math.max(0, Number(params.settings.depositMonths))),
    reminderDaysBefore: Math.min(30, Math.max(0, Math.round(params.settings.reminderDaysBefore))),
    reminderDaysAfter: params.settings.reminderDaysAfter.slice(0, 10),
    overpaymentPolicy: params.settings.overpaymentPolicy,
    requireAdminDepositApproval: Boolean(params.settings.requireAdminDepositApproval),
    unitCategories:
      params.settings.unitCategories.length > 0
        ? params.settings.unitCategories.slice(0, 20)
        : DEFAULT_UNIT_CATEGORIES,
    retentionMonths: Math.min(240, Math.max(12, Math.round(params.settings.retentionMonths))),
    privacyContactEmail: params.settings.privacyContactEmail.trim(),
    updatedBy: params.actor.uid,
  };
  try {
    await setDoc(doc(db, 'system_settings', 'global'), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'SYSTEM_SETTINGS_UPDATED',
      entityType: 'system_settings',
      entityId: 'global',
      propertyId: '',
      summary: `Updated operating policies (due day=${payload.defaultRentDueDay}, deposit approval=${payload.requireAdminDepositApproval}, overpayment=${payload.overpaymentPolicy})`,
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_settings/global');
  }
}

export async function uploadAttachment(file: File): Promise<{ url: string; filename: string; mimeType: string; sizeBytes: number }> {
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (!allowed.includes(file.type)) {
    throw new Error('Only JPG, PNG, WebP images or PDF documents are permitted.');
  }
  if (file.size === 0 || file.size > 5 * 1024 * 1024) {
    throw new Error('Attachment must be 5 MB or smaller.');
  }

  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Sign in to upload attachments.');
  }

  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });

  const res = await fetch('/api/v1/uploads', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type,
      dataBase64,
    }),
  });
  const payload = (await res.json()) as {
    url?: string;
    filename?: string;
    mimeType?: string;
    sizeBytes?: number;
    message?: string;
  };
  if (!res.ok || !payload.url) {
    throw new Error(payload.message || 'Upload failed.');
  }
  return {
    url: payload.url,
    filename: payload.filename || file.name,
    mimeType: payload.mimeType || file.type,
    sizeBytes: payload.sizeBytes || file.size,
  };
}

export async function loadWorkspaceData(profile: UserProfile): Promise<WorkspaceData> {
  const settings = await loadSystemSettings();
  const empty: WorkspaceData = {
    users: [],
    properties: [],
    buildings: [],
    units: [],
    managerAssignments: [],
    tenants: [],
    tenancies: [],
    rentCharges: [],
    payments: [],
    allocations: [],
    deposits: [],
    depositTransactions: [],
    maintenanceRequests: [],
    enquiries: [],
    notifications: [],
    auditLogs: [],
    systemSettings: settings,
  };

  if (profile.status !== 'active') {
    return empty;
  }

  if (profile.role === 'admin') {
    try {
      const [
        usersSnap,
        propsSnap,
        buildingsSnap,
        unitsSnap,
        assignSnap,
        tenantsSnap,
        tenanciesSnap,
        chargesSnap,
        paymentsSnap,
        allocSnap,
        depositsSnap,
        depTxSnap,
        maintSnap,
        enqSnap,
        notifSnap,
        auditSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(150))),
        getDocs(query(collection(db, 'properties'), limit(100))),
        getDocs(query(collection(db, 'buildings'), limit(150))),
        getDocs(query(collection(db, 'units'), limit(250))),
        getDocs(query(collection(db, 'property_managers'), limit(150))),
        getDocs(query(collection(db, 'tenants'), limit(250))),
        getDocs(query(collection(db, 'tenancies'), limit(250))),
        getDocs(query(collection(db, 'rent_charges'), limit(400))),
        getDocs(query(collection(db, 'payments'), limit(400))),
        getDocs(query(collection(db, 'payment_allocations'), limit(400))),
        getDocs(query(collection(db, 'deposits'), limit(250))),
        getDocs(query(collection(db, 'deposit_transactions'), limit(400))),
        getDocs(query(collection(db, 'maintenance_requests'), limit(250))),
        getDocs(query(collection(db, 'enquiries'), limit(200))),
        getDocs(query(collection(db, 'notifications'), limit(200))),
        getDocs(query(collection(db, 'audit_logs'), limit(250))),
      ]);

      return {
        users: usersSnap.docs.map((d) => d.data() as UserProfile),
        properties: propsSnap.docs.map((d) => d.data() as Property),
        buildings: buildingsSnap.docs.map((d) => d.data() as Building),
        units: unitsSnap.docs.map((d) => d.data() as Unit),
        managerAssignments: assignSnap.docs.map((d) => d.data() as PropertyManagerAssignment),
        tenants: tenantsSnap.docs.map((d) => d.data() as TenantProfile),
        tenancies: tenanciesSnap.docs.map((d) => d.data() as Tenancy),
        rentCharges: chargesSnap.docs.map((d) => d.data() as RentCharge),
        payments: paymentsSnap.docs.map((d) => d.data() as Payment),
        allocations: allocSnap.docs.map((d) => d.data() as PaymentAllocation),
        deposits: depositsSnap.docs.map((d) => d.data() as Deposit),
        depositTransactions: depTxSnap.docs.map((d) => d.data() as DepositTransaction),
        maintenanceRequests: maintSnap.docs.map((d) => d.data() as MaintenanceRequest),
        enquiries: enqSnap.docs.map((d) => d.data() as Enquiry),
        notifications: notifSnap.docs.map((d) => d.data() as NotificationItem),
        auditLogs: auditSnap.docs.map((d) => d.data() as AuditLog),
        systemSettings: settings,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'admin-workspace');
    }
  }

  if (profile.role === 'manager') {
    const assigned = profile.assignedPropertyIds.slice(0, 10);
    if (assigned.length === 0) {
      try {
        const [assignSnap, notifSnap] = await Promise.all([
          getDocs(query(collection(db, 'property_managers'), where('userId', '==', profile.uid), limit(50))),
          getDocs(query(collection(db, 'notifications'), where('recipientUid', '==', profile.uid), limit(50))),
        ]);
        return {
          ...empty,
          managerAssignments: assignSnap.docs.map((d) => d.data() as PropertyManagerAssignment),
          notifications: notifSnap.docs.map((d) => d.data() as NotificationItem),
        };
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'manager-empty');
      }
    }

    try {
      const [
        propsSnap,
        buildingsSnap,
        unitsSnap,
        assignSnap,
        tenantsSnap,
        tenanciesSnap,
        chargesSnap,
        paymentsSnap,
        allocSnap,
        depositsSnap,
        depTxSnap,
        maintSnap,
        enqSnap,
        notifSnap,
        auditSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'properties'), where('id', 'in', assigned), limit(50))),
        getDocs(query(collection(db, 'buildings'), where('propertyId', 'in', assigned), limit(100))),
        getDocs(query(collection(db, 'units'), where('propertyId', 'in', assigned), limit(200))),
        getDocs(query(collection(db, 'property_managers'), where('userId', '==', profile.uid), limit(50))),
        getDocs(query(collection(db, 'tenants'), where('propertyId', 'in', assigned), limit(200))),
        getDocs(query(collection(db, 'tenancies'), where('propertyId', 'in', assigned), limit(200))),
        getDocs(query(collection(db, 'rent_charges'), where('propertyId', 'in', assigned), limit(300))),
        getDocs(query(collection(db, 'payments'), where('propertyId', 'in', assigned), limit(300))),
        getDocs(query(collection(db, 'payment_allocations'), where('propertyId', 'in', assigned), limit(300))),
        getDocs(query(collection(db, 'deposits'), where('propertyId', 'in', assigned), limit(200))),
        getDocs(query(collection(db, 'deposit_transactions'), where('propertyId', 'in', assigned), limit(300))),
        getDocs(query(collection(db, 'maintenance_requests'), where('propertyId', 'in', assigned), limit(200))),
        getDocs(query(collection(db, 'enquiries'), where('propertyId', 'in', assigned), limit(150))),
        getDocs(query(collection(db, 'notifications'), where('propertyId', 'in', assigned), limit(150))),
        getDocs(query(collection(db, 'audit_logs'), where('propertyId', 'in', assigned), limit(200))),
      ]);

      return {
        ...empty,
        properties: propsSnap.docs.map((d) => d.data() as Property),
        buildings: buildingsSnap.docs.map((d) => d.data() as Building),
        units: unitsSnap.docs.map((d) => d.data() as Unit),
        managerAssignments: assignSnap.docs.map((d) => d.data() as PropertyManagerAssignment),
        tenants: tenantsSnap.docs.map((d) => d.data() as TenantProfile),
        tenancies: tenanciesSnap.docs.map((d) => d.data() as Tenancy),
        rentCharges: chargesSnap.docs.map((d) => d.data() as RentCharge),
        payments: paymentsSnap.docs.map((d) => d.data() as Payment),
        allocations: allocSnap.docs.map((d) => d.data() as PaymentAllocation),
        deposits: depositsSnap.docs.map((d) => d.data() as Deposit),
        depositTransactions: depTxSnap.docs.map((d) => d.data() as DepositTransaction),
        maintenanceRequests: maintSnap.docs.map((d) => d.data() as MaintenanceRequest),
        enquiries: enqSnap.docs.map((d) => d.data() as Enquiry),
        notifications: notifSnap.docs.map((d) => d.data() as NotificationItem),
        auditLogs: auditSnap.docs.map((d) => d.data() as AuditLog),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'manager-workspace');
    }
  }

  if (profile.role === 'maintenance') {
    try {
      const [maintSnap, notifSnap] = await Promise.all([
        getDocs(query(collection(db, 'maintenance_requests'), where('assignedToUid', '==', profile.uid), limit(100))),
        getDocs(query(collection(db, 'notifications'), where('recipientUid', '==', profile.uid), limit(50))),
      ]);
      return {
        ...empty,
        maintenanceRequests: maintSnap.docs.map((d) => d.data() as MaintenanceRequest),
        notifications: notifSnap.docs.map((d) => d.data() as NotificationItem),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'maintenance-workspace');
    }
  }

  // Tenant Portal: Scoped strictly to own tenant profile & linked tenancies
  try {
    const [
      tenantsSnap,
      tenanciesSnap,
      chargesSnap,
      paymentsSnap,
      allocSnap,
      depositsSnap,
      depTxSnap,
      maintSnap,
      notifSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'tenants'), where('userId', '==', profile.uid), limit(20))),
      getDocs(query(collection(db, 'tenancies'), where('linkedUserIds', 'array-contains', profile.uid), limit(20))),
      getDocs(query(collection(db, 'rent_charges'), where('linkedUserIds', 'array-contains', profile.uid), limit(100))),
      getDocs(query(collection(db, 'payments'), where('linkedUserIds', 'array-contains', profile.uid), limit(100))),
      getDocs(query(collection(db, 'payment_allocations'), where('linkedUserIds', 'array-contains', profile.uid), limit(150))),
      getDocs(query(collection(db, 'deposits'), where('linkedUserIds', 'array-contains', profile.uid), limit(20))),
      getDocs(query(collection(db, 'deposit_transactions'), where('linkedUserIds', 'array-contains', profile.uid), limit(50))),
      getDocs(query(collection(db, 'maintenance_requests'), where('linkedUserIds', 'array-contains', profile.uid), limit(50))),
      getDocs(query(collection(db, 'notifications'), where('recipientUid', '==', profile.uid), limit(50))),
    ]);

    return {
      ...empty,
      tenants: tenantsSnap.docs.map((d) => d.data() as TenantProfile),
      tenancies: tenanciesSnap.docs.map((d) => d.data() as Tenancy),
      rentCharges: chargesSnap.docs.map((d) => d.data() as RentCharge),
      payments: paymentsSnap.docs.map((d) => d.data() as Payment),
      allocations: allocSnap.docs.map((d) => d.data() as PaymentAllocation),
      deposits: depositsSnap.docs.map((d) => d.data() as Deposit),
      depositTransactions: depTxSnap.docs.map((d) => d.data() as DepositTransaction),
      maintenanceRequests: maintSnap.docs.map((d) => d.data() as MaintenanceRequest),
      notifications: notifSnap.docs.map((d) => d.data() as NotificationItem),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'tenant-workspace');
  }
}

// =============================================================================
// Admin User & Property Operations
// =============================================================================
export async function updateUserRoleAndStatus(params: {
  actor: UserProfile;
  targetUser: UserProfile;
  role: UserRole;
  status: 'active' | 'suspended';
  assignedPropertyIds: string[];
}) {
  try {
    await updateDoc(doc(db, 'users', params.targetUser.uid), {
      role: params.role,
      status: params.status,
      assignedPropertyIds: params.assignedPropertyIds.slice(0, 50),
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'USER_ROLE_UPDATED',
      entityType: 'user',
      entityId: params.targetUser.uid,
      propertyId: params.assignedPropertyIds[0] || '',
      summary: `Updated ${params.targetUser.email} to role=${params.role}, status=${params.status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.targetUser.uid}`);
  }
}

export async function assignManagerToProperty(params: {
  actor: UserProfile;
  manager: UserProfile;
  property: Property;
}) {
  const assignmentId = slugId('PM');
  try {
    const nextIds = Array.from(new Set([...params.manager.assignedPropertyIds, params.property.id])).slice(0, 50);
    await updateDoc(doc(db, 'users', params.manager.uid), {
      role: 'manager',
      assignedPropertyIds: nextIds,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'property_managers', assignmentId), {
      id: assignmentId,
      propertyId: params.property.id,
      propertyName: params.property.name,
      userId: params.manager.uid,
      managerName: params.manager.fullName,
      managerEmail: params.manager.email,
      status: 'active',
      assignedBy: params.actor.uid,
      assignedAt: serverTimestamp(),
      endedAt: '',
    });
    await writeAudit({
      actor: params.actor,
      action: 'MANAGER_ASSIGNED',
      entityType: 'property',
      entityId: params.property.id,
      propertyId: params.property.id,
      summary: `Assigned manager ${params.manager.fullName} to ${params.property.name}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `property_managers/${assignmentId}`);
  }
}

export async function revokeManagerFromProperty(params: {
  actor: UserProfile;
  manager: UserProfile;
  assignment: PropertyManagerAssignment;
}) {
  try {
    const nextIds = params.manager.assignedPropertyIds.filter((id) => id !== params.assignment.propertyId);
    await updateDoc(doc(db, 'users', params.manager.uid), {
      assignedPropertyIds: nextIds,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'property_managers', params.assignment.id), {
      status: 'ended',
      endedAt: new Date().toISOString(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'MANAGER_REASSIGNED',
      entityType: 'property',
      entityId: params.assignment.propertyId,
      propertyId: params.assignment.propertyId,
      summary: `Ended ${params.manager.fullName} assignment on ${params.assignment.propertyName}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `property_managers/${params.assignment.id}`);
  }
}

export async function createProperty(params: {
  actor: UserProfile;
  name: string;
  propertyCode: string;
  location: string;
  address: string;
  description: string;
  contactPhone: string;
  contactEmail: string;
  imageUrl: string;
  documentUrl?: string;
  isPublished: boolean;
}): Promise<string> {
  const id = slugId('PROP');
  try {
    await setDoc(doc(db, 'properties', id), {
      id,
      name: params.name.trim(),
      propertyCode: params.propertyCode.trim().toUpperCase(),
      location: params.location.trim(),
      address: params.address.trim(),
      description: params.description.trim(),
      contactPhone: params.contactPhone.trim(),
      contactEmail: params.contactEmail.trim(),
      imageUrl: params.imageUrl.trim(),
      ...(params.documentUrl ? { documentUrl: params.documentUrl.trim() } : {}),
      status: 'active',
      isPublished: params.isPublished,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'PROPERTY_CREATED',
      entityType: 'property',
      entityId: id,
      propertyId: id,
      summary: `Created property ${params.name} (${params.propertyCode})`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `properties/${id}`);
  }
}

export async function updateProperty(params: {
  actor: UserProfile;
  property: Property;
  updates: {
    name: string;
    location: string;
    address: string;
    description: string;
    contactPhone: string;
    contactEmail: string;
    status: 'active' | 'inactive';
    isPublished: boolean;
    documentUrl?: string;
  };
}) {
  try {
    await updateDoc(doc(db, 'properties', params.property.id), {
      name: params.updates.name.trim(),
      location: params.updates.location.trim(),
      address: params.updates.address.trim(),
      description: params.updates.description.trim(),
      contactPhone: params.updates.contactPhone.trim(),
      contactEmail: params.updates.contactEmail.trim(),
      status: params.updates.status,
      isPublished: params.updates.isPublished,
      ...(params.updates.documentUrl !== undefined ? { documentUrl: params.updates.documentUrl.trim() } : {}),
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'PROPERTY_UPDATED',
      entityType: 'property',
      entityId: params.property.id,
      propertyId: params.property.id,
      summary: `Updated property ${params.updates.name} (status=${params.updates.status}, published=${params.updates.isPublished})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `properties/${params.property.id}`);
  }
}

export async function createBuilding(params: {
  actor: UserProfile;
  propertyId: string;
  name: string;
  buildingCode: string;
  floors: number;
}): Promise<string> {
  const id = slugId('BLD');
  try {
    await setDoc(doc(db, 'buildings', id), {
      id,
      propertyId: params.propertyId,
      name: params.name.trim(),
      buildingCode: params.buildingCode.trim().toUpperCase(),
      floors: Math.max(1, Math.round(params.floors)),
      createdAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'BUILDING_CREATED',
      entityType: 'building',
      entityId: id,
      propertyId: params.propertyId,
      summary: `Added building ${params.name} (${params.buildingCode})`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `buildings/${id}`);
  }
}

export async function createUnit(params: {
  actor: UserProfile;
  property: Property;
  building?: Building;
  unitCode: string;
  title: string;
  category: UnitCategory;
  defaultRent: number;
  depositPolicyMonths: number;
  description: string;
  imageUrl: string;
  isPublished: boolean;
}): Promise<string> {
  const id = slugId('UNIT');
  try {
    await setDoc(doc(db, 'units', id), {
      id,
      propertyId: params.property.id,
      propertyName: params.property.name,
      propertyLocation: params.property.location,
      buildingId: params.building?.id || '',
      buildingName: params.building?.name || '',
      unitCode: params.unitCode.trim().toUpperCase(),
      title: params.title.trim(),
      category: params.category,
      defaultRent: Math.round(params.defaultRent),
      depositPolicyMonths: params.depositPolicyMonths,
      description: params.description.trim(),
      imageUrl: params.imageUrl.trim(),
      occupancyStatus: 'vacant',
      isPublished: params.isPublished,
      activeTenancyId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'UNIT_CREATED',
      entityType: 'unit',
      entityId: id,
      propertyId: params.property.id,
      summary: `Created unit ${params.unitCode} (${params.category}) at ${params.property.name}`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `units/${id}`);
  }
}

export async function updateUnitListingAndRent(params: {
  actor: UserProfile;
  unit: Unit;
  defaultRent: number;
  isPublished: boolean;
}) {
  try {
    await updateDoc(doc(db, 'units', params.unit.id), {
      defaultRent: Math.round(params.defaultRent),
      isPublished: params.isPublished,
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'UNIT_UPDATED',
      entityType: 'unit',
      entityId: params.unit.id,
      propertyId: params.unit.propertyId,
      summary: `Updated unit ${params.unit.unitCode}: default rent KSh ${Math.round(params.defaultRent)}, published=${params.isPublished}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `units/${params.unit.id}`);
  }
}

// =============================================================================
// Tenant & Shared Tenancy Operations (FR-018, FR-021..033, BR-002..007)
// =============================================================================
export async function createTenant(params: {
  actor: UserProfile;
  propertyId: string;
  userId?: string;
  fullName: string;
  email: string;
  phone: string;
  identificationRef: string;
  emergencyContact: string;
}): Promise<string> {
  const id = slugId('TNT');
  try {
    await setDoc(doc(db, 'tenants', id), {
      id,
      userId: (params.userId || '').trim(),
      propertyId: params.propertyId,
      fullName: params.fullName.trim(),
      email: params.email.trim(),
      phone: params.phone.trim(),
      identificationRef: params.identificationRef.trim(),
      emergencyContact: params.emergencyContact.trim(),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'TENANT_REGISTERED',
      entityType: 'tenant',
      entityId: id,
      propertyId: params.propertyId,
      summary: `Registered tenant profile for ${params.fullName}`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `tenants/${id}`);
  }
}

export async function createTenancy(params: {
  actor: UserProfile;
  unit: Unit;
  tenants: TenantProfile[];
  startDate: string;
  endDate: string;
  agreedRent: number;
  rentDueDay: number;
  depositAmount: number;
  status: 'active' | 'pending';
  termsNotes: string;
  agreementDocUrl?: string;
}): Promise<string> {
  if (params.tenants.length === 0) {
    throw new Error('At least one tenant is required to register a tenancy.');
  }
  const tenancyId = slugId('TEN');
  const unitRef = doc(db, 'units', params.unit.id);
  const tenancyRef = doc(db, 'tenancies', tenancyId);
  const depositRef = doc(db, 'deposits', tenancyId);

  const tenantIds = params.tenants.map((t) => t.id);
  const tenantNames = params.tenants.map((t) => t.fullName);
  const linkedUserIds = Array.from(
    new Set(params.tenants.map((t) => t.userId).filter((uid) => uid && uid.length > 0))
  );

  try {
    await runTransaction(db, async (tx) => {
      const unitSnap = await tx.get(unitRef);
      if (!unitSnap.exists()) {
        throw new Error('Selected rental unit does not exist.');
      }
      const latestUnit = unitSnap.data() as Unit;
      if (
        params.status === 'active' &&
        (latestUnit.occupancyStatus === 'occupied' || latestUnit.activeTenancyId !== '')
      ) {
        throw new Error(
          `Unit ${latestUnit.unitCode} already has an active tenancy (${latestUnit.activeTenancyId}). Overlapping active tenancies are not permitted.`
        );
      }

      tx.set(tenancyRef, {
        id: tenancyId,
        propertyId: latestUnit.propertyId,
        propertyName: latestUnit.propertyName,
        unitId: latestUnit.id,
        unitCode: latestUnit.unitCode,
        buildingName: latestUnit.buildingName || '',
        startDate: params.startDate,
        endDate: params.endDate || '',
        agreedRent: Math.round(params.agreedRent),
        rentDueDay: Math.min(28, Math.max(1, Math.round(params.rentDueDay))),
        depositAmount: Math.round(params.depositAmount),
        balanceModel: 'JOINT',
        status: params.status,
        tenantIds,
        linkedUserIds,
        tenantNames,
        termsNotes: params.termsNotes.trim(),
        ...(params.agreementDocUrl ? { agreementDocUrl: params.agreementDocUrl.trim() } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(depositRef, {
        id: tenancyId,
        tenancyId,
        propertyId: latestUnit.propertyId,
        unitId: latestUnit.id,
        requiredAmount: Math.round(params.depositAmount),
        receivedAmount: 0,
        deductedAmount: 0,
        refundedAmount: 0,
        refundableBalance: 0,
        status: 'pending',
        linkedUserIds,
        updatedAt: serverTimestamp(),
      });

      if (params.status === 'active') {
        tx.update(unitRef, {
          occupancyStatus: 'occupied',
          activeTenancyId: tenancyId,
          isPublished: false,
          updatedAt: serverTimestamp(),
        });
      }
    });

    await writeAudit({
      actor: params.actor,
      action: 'TENANCY_CREATED',
      entityType: 'tenancy',
      entityId: tenancyId,
      propertyId: params.unit.propertyId,
      summary: `Created ${params.status} joint tenancy on ${params.unit.unitCode} for ${tenantNames.join(', ')} at KSh ${Math.round(params.agreedRent)}/mo`,
    });

    return tenancyId;
  } catch (err) {
    if (err instanceof Error && (err.message.includes('Overlapping') || err.message.includes('does not exist'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `tenancies/${tenancyId}`);
  }
}

export async function updateTenancyStatus(params: {
  actor: UserProfile;
  tenancy: Tenancy;
  nextStatus: TenancyStatus;
  endDate?: string;
  agreedRent?: number;
  termsNotes?: string;
}) {
  const tenancyRef = doc(db, 'tenancies', params.tenancy.id);
  const unitRef = doc(db, 'units', params.tenancy.unitId);

  try {
    await runTransaction(db, async (tx) => {
      const unitSnap = await tx.get(unitRef);
      if (!unitSnap.exists()) throw new Error('Unit not found.');
      const unit = unitSnap.data() as Unit;

      if (
        params.nextStatus === 'active' &&
        unit.activeTenancyId &&
        unit.activeTenancyId !== params.tenancy.id
      ) {
        throw new Error(`Unit ${unit.unitCode} already has another active tenancy.`);
      }

      tx.update(tenancyRef, {
        status: params.nextStatus,
        endDate: params.endDate ?? params.tenancy.endDate,
        agreedRent: params.agreedRent ? Math.round(params.agreedRent) : params.tenancy.agreedRent,
        termsNotes: params.termsNotes ?? params.tenancy.termsNotes,
        updatedAt: serverTimestamp(),
      });

      if (params.nextStatus === 'active') {
        tx.update(unitRef, {
          occupancyStatus: 'occupied',
          activeTenancyId: params.tenancy.id,
          isPublished: false,
          updatedAt: serverTimestamp(),
        });
      } else if (params.nextStatus === 'ended' || params.nextStatus === 'terminated') {
        if (unit.activeTenancyId === params.tenancy.id) {
          tx.update(unitRef, {
            occupancyStatus: 'vacant',
            activeTenancyId: '',
            updatedAt: serverTimestamp(),
          });
        }
      }
    });

    await writeAudit({
      actor: params.actor,
      action: 'TENANCY_UPDATED',
      entityType: 'tenancy',
      entityId: params.tenancy.id,
      propertyId: params.tenancy.propertyId,
      summary: `Updated tenancy ${params.tenancy.unitCode} status to ${params.nextStatus}`,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('already has another active')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `tenancies/${params.tenancy.id}`);
  }
}

export async function amendTenancyCoTenants(params: {
  actor: UserProfile;
  tenancy: Tenancy;
  tenants: TenantProfile[];
  rentCharges: RentCharge[];
  deposit?: Deposit;
  note: string;
}) {
  if (params.tenants.length === 0) {
    throw new Error('A tenancy must maintain at least one linked tenant.');
  }
  const tenantIds = params.tenants.map((t) => t.id);
  const tenantNames = params.tenants.map((t) => t.fullName);
  const linkedUserIds = Array.from(
    new Set(params.tenants.map((t) => t.userId).filter((uid) => uid && uid.length > 0))
  );

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenancies', params.tenancy.id), {
      tenantIds,
      tenantNames,
      linkedUserIds,
      termsNotes: params.note.trim() || params.tenancy.termsNotes,
      updatedAt: serverTimestamp(),
    });

    for (const c of params.rentCharges.filter((ch) => ch.tenancyId === params.tenancy.id)) {
      batch.update(doc(db, 'rent_charges', c.id), {
        linkedUserIds,
        updatedAt: serverTimestamp(),
      });
    }

    if (params.deposit) {
      batch.update(doc(db, 'deposits', params.deposit.id), {
        linkedUserIds,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    await writeAudit({
      actor: params.actor,
      action: 'TENANCY_COTENANTS_AMENDED',
      entityType: 'tenancy',
      entityId: params.tenancy.id,
      propertyId: params.tenancy.propertyId,
      summary: `Amended joint co-tenants on ${params.tenancy.unitCode} to: ${tenantNames.join(', ')}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tenancies/${params.tenancy.id}`);
  }
}

export async function updateTenantSelfProfile(params: {
  actor: UserProfile;
  tenantProfiles: TenantProfile[];
  phone: string;
  emergencyContact: string;
}) {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', params.actor.uid), {
      phone: params.phone.trim(),
      updatedAt: serverTimestamp(),
    });
    for (const tp of params.tenantProfiles.filter((t) => t.userId === params.actor.uid)) {
      batch.update(doc(db, 'tenants', tp.id), {
        phone: params.phone.trim(),
        emergencyContact: params.emergencyContact.trim(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.actor.uid}`);
  }
}

// =============================================================================
// Rent Charge Generation (Idempotent per Tenancy + Period — FR-034..036)
// =============================================================================
export async function generateMonthlyRentCharges(params: {
  actor: UserProfile;
  tenancies: Tenancy[];
  period?: string;
}): Promise<{ createdCount: number; skippedCount: number }> {
  const period = params.period || currentRentPeriod();
  const activeTenancies = params.tenancies.filter((t) => t.status === 'active');
  let createdCount = 0;
  let skippedCount = 0;

  for (const tenancy of activeTenancies) {
    const chargeId = `${tenancy.id}_${period}`;
    const chargeRef = doc(db, 'rent_charges', chargeId);

    try {
      const created = await runTransaction(db, async (tx) => {
        const existingSnap = await tx.get(chargeRef);
        if (existingSnap.exists()) {
          return false;
        }
        const dueDay = String(tenancy.rentDueDay || 1).padStart(2, '0');
        tx.set(chargeRef, {
          id: chargeId,
          tenancyId: tenancy.id,
          propertyId: tenancy.propertyId,
          unitId: tenancy.unitId,
          period,
          dueDate: `${period}-${dueDay}`,
          amount: tenancy.agreedRent,
          allocatedAmount: 0,
          balance: tenancy.agreedRent,
          status: 'unpaid',
          linkedUserIds: tenancy.linkedUserIds,
          createdBy: params.actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      });

      if (created) {
        createdCount += 1;
        await writeAudit({
          actor: params.actor,
          action: 'RENT_CHARGE_GENERATED',
          entityType: 'rent_charge',
          entityId: chargeId,
          propertyId: tenancy.propertyId,
          summary: `Generated ${period} rent charge of KSh ${tenancy.agreedRent} for ${tenancy.unitCode}`,
        });
      } else {
        skippedCount += 1;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `rent_charges/${chargeId}`);
    }
  }

  return { createdCount, skippedCount };
}

// =============================================================================
// Payment Allocation & Manual Payment Recording (FIFO + Idempotency)
// =============================================================================
export async function allocateConfirmedPayment(params: {
  paymentId: string;
  tenancy: Tenancy;
  amount: number;
  charges: RentCharge[];
}): Promise<{ allocatedTotal: number; unallocatedRemaining: number }> {
  const unpaidCharges = [...params.charges]
    .filter((c) => c.tenancyId === params.tenancy.id && c.balance > 0 && c.status !== 'waived')
    .sort((a, b) => a.period.localeCompare(b.period));

  let remaining = Math.round(params.amount);
  let allocatedTotal = 0;

  const batch = writeBatch(db);

  for (const charge of unpaidCharges) {
    if (remaining <= 0) break;
    const applyAmount = Math.min(remaining, charge.balance);
    const nextAllocated = charge.allocatedAmount + applyAmount;
    const nextBalance = charge.amount - nextAllocated;
    const nextStatus = nextBalance <= 0 ? 'paid' : 'partial';

    batch.update(doc(db, 'rent_charges', charge.id), {
      allocatedAmount: nextAllocated,
      balance: nextBalance,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });

    const allocId = slugId('ALLOC');
    batch.set(doc(db, 'payment_allocations', allocId), {
      id: allocId,
      paymentId: params.paymentId,
      rentChargeId: charge.id,
      tenancyId: params.tenancy.id,
      propertyId: params.tenancy.propertyId,
      allocatedAmount: applyAmount,
      linkedUserIds: params.tenancy.linkedUserIds,
      createdAt: serverTimestamp(),
    });

    remaining -= applyAmount;
    allocatedTotal += applyAmount;
  }

  await batch.commit();
  return { allocatedTotal, unallocatedRemaining: remaining };
}

export async function recordManualPayment(params: {
  actor: UserProfile;
  tenancy: Tenancy;
  charges: RentCharge[];
  existingPayments: Payment[];
  method: 'cash' | 'bank';
  amount: number;
  paidByName: string;
  reference: string;
  receivedAt: string;
}): Promise<Payment> {
  const cleanRef = params.reference.trim().toUpperCase();
  if (!cleanRef) {
    throw new Error('A unique payment reference is required.');
  }
  const duplicate = params.existingPayments.find(
    (p) => p.reference.toUpperCase() === cleanRef && p.status !== 'failed' && p.status !== 'cancelled'
  );
  if (duplicate) {
    throw new Error(`Duplicate reference "${cleanRef}" detected. Duplicate crediting is blocked (BR-013).`);
  }

  const paymentId = slugId('PAY');
  const receiptNumber = `RCT-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
  const roundedAmount = Math.round(params.amount);

  try {
    const { allocatedTotal, unallocatedRemaining } = await allocateConfirmedPayment({
      paymentId,
      tenancy: params.tenancy,
      amount: roundedAmount,
      charges: params.charges,
    });

    const paymentDoc: Payment = {
      id: paymentId,
      tenancyId: params.tenancy.id,
      propertyId: params.tenancy.propertyId,
      unitId: params.tenancy.unitId,
      paidByName: params.paidByName.trim(),
      amount: roundedAmount,
      allocatedAmount: allocatedTotal,
      unallocatedAmount: unallocatedRemaining,
      method: params.method,
      status: 'confirmed',
      reference: cleanRef,
      checkoutRequestId: '',
      mpesaReceiptNumber: '',
      phoneNumber: '',
      receiptNumber,
      recordedBy: params.actor.uid,
      recordedByName: params.actor.fullName,
      reversalReason: '',
      linkedUserIds: params.tenancy.linkedUserIds,
      receivedAt: params.receivedAt,
    };

    await setDoc(doc(db, 'payments', paymentId), {
      ...paymentDoc,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await writeAudit({
      actor: params.actor,
      action: 'MANUAL_PAYMENT_RECORDED',
      entityType: 'payment',
      entityId: paymentId,
      propertyId: params.tenancy.propertyId,
      summary: `Recorded ${params.method.toUpperCase()} payment of KSh ${roundedAmount} (Ref ${cleanRef}, Receipt ${receiptNumber}) for ${params.tenancy.unitCode}`,
    });

    return paymentDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payments/${paymentId}`);
  }
}

export async function reverseConfirmedPayment(params: {
  actor: UserProfile;
  payment: Payment;
  allocations: PaymentAllocation[];
  charges: RentCharge[];
  reason: string;
}) {
  if (params.payment.status !== 'confirmed') {
    throw new Error('Only confirmed payments can be reversed.');
  }
  if (!params.reason.trim()) {
    throw new Error('A documented reason is required for financial reversals (BR-017).');
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'payments', params.payment.id), {
      status: 'reversed',
      reversalReason: params.reason.trim(),
      updatedAt: serverTimestamp(),
    });

    const relatedAllocs = params.allocations.filter((a) => a.paymentId === params.payment.id);
    for (const alloc of relatedAllocs) {
      const charge = params.charges.find((c) => c.id === alloc.rentChargeId);
      if (charge) {
        const nextAlloc = Math.max(0, charge.allocatedAmount - alloc.allocatedAmount);
        const nextBalance = charge.amount - nextAlloc;
        batch.update(doc(db, 'rent_charges', charge.id), {
          allocatedAmount: nextAlloc,
          balance: nextBalance,
          status: nextAlloc === 0 ? 'unpaid' : nextBalance === 0 ? 'paid' : 'partial',
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();

    await writeAudit({
      actor: params.actor,
      action: 'PAYMENT_REVERSED',
      entityType: 'payment',
      entityId: params.payment.id,
      propertyId: params.payment.propertyId,
      summary: `Reversed payment ${params.payment.receiptNumber} (KSh ${params.payment.amount}): ${params.reason}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payments/${params.payment.id}`);
  }
}

export async function applyAdvanceCreditToCharges(params: {
  actor: UserProfile;
  tenancy: Tenancy;
  payments: Payment[];
  charges: RentCharge[];
}): Promise<{ appliedTotal: number; allocationCount: number }> {
  const creditPayments = params.payments
    .filter((p) => p.tenancyId === params.tenancy.id && p.status === 'confirmed' && p.unallocatedAmount > 0)
    .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));

  const openCharges = params.charges
    .filter((c) => c.tenancyId === params.tenancy.id && c.balance > 0 && c.status !== 'waived')
    .sort((a, b) => a.period.localeCompare(b.period));

  if (creditPayments.length === 0 || openCharges.length === 0) {
    return { appliedTotal: 0, allocationCount: 0 };
  }

  const batch = writeBatch(db);
  let appliedTotal = 0;
  let allocationCount = 0;

  const chargeState = openCharges.map((c) => ({ ...c }));

  for (const pmt of creditPayments) {
    let available = pmt.unallocatedAmount;
    let pmtAllocatedAdd = 0;

    for (const ch of chargeState) {
      if (available <= 0) break;
      if (ch.balance <= 0) continue;

      const applyAmount = Math.min(available, ch.balance);
      ch.allocatedAmount += applyAmount;
      ch.balance = Math.max(0, ch.amount - ch.allocatedAmount);
      ch.status = ch.balance === 0 ? 'paid' : 'partial';

      const allocId = slugId('ALLOC');
      batch.set(doc(db, 'payment_allocations', allocId), {
        id: allocId,
        paymentId: pmt.id,
        rentChargeId: ch.id,
        tenancyId: params.tenancy.id,
        propertyId: params.tenancy.propertyId,
        allocatedAmount: applyAmount,
        linkedUserIds: params.tenancy.linkedUserIds,
        createdAt: serverTimestamp(),
      });

      available -= applyAmount;
      pmtAllocatedAdd += applyAmount;
      appliedTotal += applyAmount;
      allocationCount += 1;
    }

    if (pmtAllocatedAdd > 0) {
      batch.update(doc(db, 'payments', pmt.id), {
        allocatedAmount: pmt.allocatedAmount + pmtAllocatedAdd,
        unallocatedAmount: pmt.unallocatedAmount - pmtAllocatedAdd,
        updatedAt: serverTimestamp(),
      });
    }
  }

  for (const ch of chargeState) {
    const orig = openCharges.find((o) => o.id === ch.id);
    if (orig && orig.balance !== ch.balance) {
      batch.update(doc(db, 'rent_charges', ch.id), {
        allocatedAmount: ch.allocatedAmount,
        balance: ch.balance,
        status: ch.status,
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (appliedTotal === 0) {
    return { appliedTotal: 0, allocationCount: 0 };
  }

  try {
    await batch.commit();
    await writeAudit({
      actor: params.actor,
      action: 'ADVANCE_CREDIT_APPLIED',
      entityType: 'tenancy',
      entityId: params.tenancy.id,
      propertyId: params.tenancy.propertyId,
      summary: `Applied KSh ${appliedTotal} of advance credit across ${allocationCount} allocation(s) on ${params.tenancy.unitCode}`,
    });
    return { appliedTotal, allocationCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tenancies/${params.tenancy.id}`);
  }
}

export async function adjustOrWaiveRentCharge(params: {
  actor: UserProfile;
  charge: RentCharge;
  newAmount: number;
  waive: boolean;
  reason: string;
}) {
  if (!params.reason.trim()) {
    throw new Error('A documented reason is required for rent charge adjustments (BR-017).');
  }
  const rounded = Math.max(0, Math.round(params.newAmount));
  if (!params.waive && rounded < params.charge.allocatedAmount) {
    throw new Error(
      `Adjusted amount (KSh ${rounded.toLocaleString()}) cannot be less than already allocated payments (KSh ${params.charge.allocatedAmount.toLocaleString()}).`
    );
  }
  const nextBalance = params.waive ? 0 : Math.max(0, rounded - params.charge.allocatedAmount);
  const nextStatus = params.waive
    ? 'waived'
    : nextBalance === 0
    ? 'paid'
    : params.charge.allocatedAmount > 0
    ? 'partial'
    : 'unpaid';

  try {
    await updateDoc(doc(db, 'rent_charges', params.charge.id), {
      amount: params.waive ? params.charge.amount : rounded,
      balance: nextBalance,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: params.waive ? 'RENT_CHARGE_WAIVED' : 'RENT_CHARGE_ADJUSTED',
      entityType: 'rent_charge',
      entityId: params.charge.id,
      propertyId: params.charge.propertyId,
      summary: `${params.waive ? 'Waived' : `Adjusted to KSh ${rounded}`} charge ${params.charge.period}: ${params.reason.trim()}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rent_charges/${params.charge.id}`);
  }
}

// =============================================================================
// M-Pesa STK Push & Verified Callback Reconciliation
// =============================================================================
export async function initiateMpesaStkPush(params: {
  actor: UserProfile;
  tenancy: Tenancy;
  phoneNumber: string;
  amount: number;
}): Promise<{ payment: Payment; checkoutRequestId: string; mode: 'live' | 'sandbox'; message: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Authentication required to initiate M-Pesa payment.');
  }

  const paymentId = slugId('PAY');
  const receiptNumber = `RCT-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
  const roundedAmount = Math.round(params.amount);

  const response = await fetch('/api/v1/payments/mpesa/stk-push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      tenancyId: params.tenancy.id,
      paymentId,
      unitCode: params.tenancy.unitCode,
      phoneNumber: params.phoneNumber,
      amount: roundedAmount,
    }),
  });

  const payload = (await response.json()) as {
    checkoutRequestId?: string;
    phoneNumber?: string;
    mode?: 'live' | 'sandbox';
    message?: string;
  };
  if (!response.ok || !payload.checkoutRequestId) {
    throw new Error(payload.message || 'Failed to initiate M-Pesa STK Push.');
  }

  const paymentDoc: Payment = {
    id: paymentId,
    tenancyId: params.tenancy.id,
    propertyId: params.tenancy.propertyId,
    unitId: params.tenancy.unitId,
    paidByName: params.actor.fullName,
    amount: roundedAmount,
    allocatedAmount: 0,
    unallocatedAmount: roundedAmount,
    method: 'mpesa',
    status: 'pending',
    reference: payload.checkoutRequestId,
    checkoutRequestId: payload.checkoutRequestId,
    mpesaReceiptNumber: '',
    phoneNumber: payload.phoneNumber || params.phoneNumber,
    receiptNumber,
    recordedBy: params.actor.uid,
    recordedByName: params.actor.fullName,
    reversalReason: '',
    linkedUserIds: params.tenancy.linkedUserIds,
    receivedAt: new Date().toISOString(),
  };

  try {
    await setDoc(doc(db, 'payments', paymentId), {
      ...paymentDoc,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      payment: paymentDoc,
      checkoutRequestId: payload.checkoutRequestId,
      mode: payload.mode || 'sandbox',
      message: payload.message || 'STK Push initiated.',
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `payments/${paymentId}`);
  }
}

export async function reconcileMpesaCallbackOutcome(params: {
  actor: UserProfile;
  payment: Payment;
  tenancy: Tenancy;
  charges: RentCharge[];
  scenario: 'success' | 'cancelled' | 'timeout' | 'duplicate_replay';
}): Promise<{ outcome: string; detail: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Authentication required.');

  const res = await fetch('/api/v1/payments/mpesa/simulate-callback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      checkoutRequestId: params.payment.checkoutRequestId,
      scenario: params.scenario,
    }),
  });
  const data = (await res.json()) as {
    outcome: 'processed' | 'duplicate_ignored' | 'rejected';
    transaction?: { status: 'confirmed' | 'cancelled' | 'failed'; mpesaReceiptNumber: string; resultDesc: string };
    entry?: { detail: string };
    message?: string;
  };
  if (!res.ok) {
    throw new Error(data.message || 'Callback processing failed.');
  }

  if (data.outcome === 'duplicate_ignored') {
    return {
      outcome: 'duplicate_ignored',
      detail: data.entry?.detail || 'Duplicate callback ignored without double crediting.',
    };
  }

  if (data.transaction?.status === 'confirmed' && params.payment.status === 'pending') {
    const { allocatedTotal, unallocatedRemaining } = await allocateConfirmedPayment({
      paymentId: params.payment.id,
      tenancy: params.tenancy,
      amount: params.payment.amount,
      charges: params.charges,
    });

    try {
      await updateDoc(doc(db, 'payments', params.payment.id), {
        status: 'confirmed',
        mpesaReceiptNumber: data.transaction.mpesaReceiptNumber,
        allocatedAmount: allocatedTotal,
        unallocatedAmount: unallocatedRemaining,
        updatedAt: serverTimestamp(),
      });
      await writeAudit({
        actor: params.actor,
        action: 'MPESA_PAYMENT_CONFIRMED',
        entityType: 'payment',
        entityId: params.payment.id,
        propertyId: params.tenancy.propertyId,
        summary: `M-Pesa callback confirmed ${data.transaction.mpesaReceiptNumber} for KSh ${params.payment.amount} on ${params.tenancy.unitCode}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `payments/${params.payment.id}`);
    }

    return {
      outcome: 'confirmed',
      detail: `Confirmed ${data.transaction.mpesaReceiptNumber} — KSh ${params.payment.amount.toLocaleString()} credited and allocated.`,
    };
  }

  if (data.transaction && (data.transaction.status === 'cancelled' || data.transaction.status === 'failed')) {
    if (params.payment.status === 'pending') {
      try {
        await updateDoc(doc(db, 'payments', params.payment.id), {
          status: data.transaction.status,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `payments/${params.payment.id}`);
      }
    }
    return {
      outcome: data.transaction.status,
      detail: `${data.transaction.resultDesc} Rent was NOT credited.`,
    };
  }

  return {
    outcome: data.outcome,
    detail: data.entry?.detail || 'Callback processed.',
  };
}

// =============================================================================
// Refundable Security Deposit Ledger (BR-010, BR-014, Section 7.2)
// =============================================================================
export async function recordDepositTransaction(params: {
  actor: UserProfile;
  deposit: Deposit;
  type: DepositTxType;
  amount: number;
  reason: string;
  method: 'mpesa' | 'bank' | 'cash' | 'internal';
  reference: string;
  requireAdminApproval?: boolean;
}): Promise<{ approvalStatus: 'approved' | 'pending_approval' }> {
  const rounded = Math.round(params.amount);
  if (rounded <= 0) throw new Error('Deposit transaction amount must be positive.');
  if (!params.reason.trim()) throw new Error('A documented reason is required.');

  const needsApproval =
    params.type === 'deduction' &&
    Boolean(params.requireAdminApproval) &&
    params.actor.role !== 'admin';

  const depositRef = doc(db, 'deposits', params.deposit.id);
  const txId = slugId('DTX');
  const txRef = doc(db, 'deposit_transactions', txId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(depositRef);
      if (!snap.exists()) throw new Error('Deposit ledger not found.');
      const current = snap.data() as Deposit;

      if (needsApproval) {
        if (rounded > current.refundableBalance) {
          throw new Error(
            `Proposed deduction of KSh ${rounded.toLocaleString()} exceeds available refundable deposit balance of KSh ${current.refundableBalance.toLocaleString()}.`
          );
        }
        tx.set(txRef, {
          id: txId,
          depositId: current.id,
          tenancyId: current.tenancyId,
          propertyId: current.propertyId,
          type: params.type,
          amount: rounded,
          reason: params.reason.trim(),
          method: params.method,
          reference: params.reference.trim() || txId,
          actorId: params.actor.uid,
          actorName: params.actor.fullName,
          approvalStatus: 'pending_approval',
          approvedBy: '',
          linkedUserIds: current.linkedUserIds,
          createdAt: serverTimestamp(),
        });
        return;
      }

      let nextReceived = current.receivedAmount;
      let nextDeducted = current.deductedAmount;
      let nextRefunded = current.refundedAmount;

      if (params.type === 'receipt') {
        nextReceived += rounded;
      } else if (params.type === 'deduction') {
        if (rounded > current.refundableBalance) {
          throw new Error(
            `Deduction of KSh ${rounded.toLocaleString()} exceeds available refundable deposit balance of KSh ${current.refundableBalance.toLocaleString()}.`
          );
        }
        nextDeducted += rounded;
      } else if (params.type === 'refund') {
        if (rounded > current.refundableBalance) {
          throw new Error(
            `Refund of KSh ${rounded.toLocaleString()} exceeds available refundable deposit balance of KSh ${current.refundableBalance.toLocaleString()}.`
          );
        }
        nextRefunded += rounded;
      } else {
        nextReceived += rounded;
      }

      const nextBalance = Math.max(0, nextReceived - nextDeducted - nextRefunded);
      const nextStatus: Deposit['status'] =
        nextReceived === 0
          ? 'pending'
          : nextBalance === 0 && nextRefunded > 0
          ? 'refunded'
          : nextRefunded > 0
          ? 'partially_refunded'
          : 'held';

      tx.update(depositRef, {
        receivedAmount: nextReceived,
        deductedAmount: nextDeducted,
        refundedAmount: nextRefunded,
        refundableBalance: nextBalance,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        id: txId,
        depositId: current.id,
        tenancyId: current.tenancyId,
        propertyId: current.propertyId,
        type: params.type,
        amount: rounded,
        reason: params.reason.trim(),
        method: params.method,
        reference: params.reference.trim() || txId,
        actorId: params.actor.uid,
        actorName: params.actor.fullName,
        approvalStatus: 'approved',
        approvedBy: params.actor.fullName,
        linkedUserIds: current.linkedUserIds,
        createdAt: serverTimestamp(),
      });
    });

    await writeAudit({
      actor: params.actor,
      action: needsApproval ? 'DEPOSIT_DEDUCTION_PROPOSED' : `DEPOSIT_${params.type.toUpperCase()}`,
      entityType: 'deposit',
      entityId: params.deposit.id,
      propertyId: params.deposit.propertyId,
      summary: needsApproval
        ? `Proposed deposit deduction of KSh ${rounded} pending admin approval: ${params.reason}`
        : `Recorded deposit ${params.type} of KSh ${rounded}: ${params.reason}`,
    });

    return { approvalStatus: needsApproval ? 'pending_approval' : 'approved' };
  } catch (err) {
    if (err instanceof Error && err.message.includes('exceeds available refundable deposit')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `deposits/${params.deposit.id}`);
  }
}

export async function reviewDepositDeduction(params: {
  actor: UserProfile;
  deposit: Deposit;
  tx: DepositTransaction;
  decision: 'approved' | 'rejected';
}) {
  const depositRef = doc(db, 'deposits', params.deposit.id);
  const txRef = doc(db, 'deposit_transactions', params.tx.id);

  try {
    await runTransaction(db, async (txn) => {
      const depSnap = await txn.get(depositRef);
      const txSnap = await txn.get(txRef);
      if (!depSnap.exists() || !txSnap.exists()) {
        throw new Error('Deposit or transaction record not found.');
      }
      const current = depSnap.data() as Deposit;
      const txData = txSnap.data() as DepositTransaction;
      if (txData.approvalStatus !== 'pending_approval') {
        throw new Error('This deposit entry has already been reviewed.');
      }

      if (params.decision === 'approved') {
        if (txData.amount > current.refundableBalance) {
          throw new Error(
            `Cannot approve deduction of KSh ${txData.amount.toLocaleString()}: exceeds refundable balance of KSh ${current.refundableBalance.toLocaleString()}.`
          );
        }
        const nextDeducted = current.deductedAmount + txData.amount;
        const nextBalance = Math.max(0, current.receivedAmount - nextDeducted - current.refundedAmount);
        txn.update(depositRef, {
          deductedAmount: nextDeducted,
          refundableBalance: nextBalance,
          updatedAt: serverTimestamp(),
        });
      }

      txn.update(txRef, {
        approvalStatus: params.decision,
        approvedBy: params.actor.fullName,
      });
    });

    await writeAudit({
      actor: params.actor,
      action: params.decision === 'approved' ? 'DEPOSIT_DEDUCTION_APPROVED' : 'DEPOSIT_DEDUCTION_REJECTED',
      entityType: 'deposit',
      entityId: params.deposit.id,
      propertyId: params.deposit.propertyId,
      summary: `${params.decision === 'approved' ? 'Approved' : 'Rejected'} proposed deposit deduction of KSh ${params.tx.amount} (${params.tx.reason})`,
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('already been reviewed') || err.message.includes('exceeds refundable'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `deposit_transactions/${params.tx.id}`);
  }
}

// =============================================================================
// Maintenance, Enquiries, and Rent Reminders
// =============================================================================
export async function createMaintenanceRequest(params: {
  actor: UserProfile;
  propertyId: string;
  propertyName: string;
  unitId: string;
  unitCode: string;
  tenancyId?: string;
  linkedUserIds: string[];
  title: string;
  description: string;
  priority: MaintenancePriority;
  evidenceUrl?: string;
}): Promise<string> {
  const id = slugId('MNT');
  try {
    await setDoc(doc(db, 'maintenance_requests', id), {
      id,
      propertyId: params.propertyId,
      propertyName: params.propertyName,
      unitId: params.unitId,
      unitCode: params.unitCode,
      tenancyId: params.tenancyId || '',
      submittedByUid: params.actor.uid,
      submittedByName: params.actor.fullName,
      title: params.title.trim(),
      description: params.description.trim(),
      priority: params.priority,
      status: 'submitted',
      assignedToUid: '',
      assignedToName: '',
      resolutionNotes: '',
      ...(params.evidenceUrl ? { evidenceUrl: params.evidenceUrl.trim() } : {}),
      linkedUserIds: params.linkedUserIds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'MAINTENANCE_CREATED',
      entityType: 'maintenance',
      entityId: id,
      propertyId: params.propertyId,
      summary: `Maintenance ticket "${params.title}" logged for unit ${params.unitCode}`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `maintenance_requests/${id}`);
  }
}

export async function updateMaintenanceStatus(params: {
  actor: UserProfile;
  request: MaintenanceRequest;
  status: MaintenanceStatus;
  assignedToUid?: string;
  assignedToName?: string;
  resolutionNotes?: string;
  evidenceUrl?: string;
}) {
  try {
    await updateDoc(doc(db, 'maintenance_requests', params.request.id), {
      status: params.status,
      assignedToUid: params.assignedToUid ?? params.request.assignedToUid,
      assignedToName: params.assignedToName ?? params.request.assignedToName,
      resolutionNotes: params.resolutionNotes ?? params.request.resolutionNotes,
      ...(params.evidenceUrl !== undefined ? { evidenceUrl: params.evidenceUrl.trim() } : {}),
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'MAINTENANCE_UPDATED',
      entityType: 'maintenance',
      entityId: params.request.id,
      propertyId: params.request.propertyId,
      summary: `Updated maintenance "${params.request.title}" to ${params.status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `maintenance_requests/${params.request.id}`);
  }
}

export async function updateEnquiryResponse(params: {
  actor: UserProfile;
  enquiry: Enquiry;
  status: EnquiryStatus;
  responseNote: string;
}) {
  try {
    await updateDoc(doc(db, 'enquiries', params.enquiry.id), {
      status: params.status,
      responseNote: params.responseNote.trim(),
      updatedAt: serverTimestamp(),
    });
    await writeAudit({
      actor: params.actor,
      action: 'ENQUIRY_UPDATED',
      entityType: 'enquiry',
      entityId: params.enquiry.id,
      propertyId: params.enquiry.propertyId,
      summary: `Updated enquiry from ${params.enquiry.visitorName} to ${params.status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `enquiries/${params.enquiry.id}`);
  }
}

export async function queueRentReminders(params: {
  actor: UserProfile;
  tenancies: Tenancy[];
  charges: RentCharge[];
  reminderType: NotificationType;
  settings?: SystemSettings;
}): Promise<number> {
  const unpaidByTenancy = new Map<string, number>();
  for (const c of params.charges) {
    if (c.balance > 0 && c.status !== 'waived') {
      unpaidByTenancy.set(c.tenancyId, (unpaidByTenancy.get(c.tenancyId) || 0) + c.balance);
    }
  }

  let sentCount = 0;
  for (const tenancy of params.tenancies) {
    if (tenancy.status !== 'active') continue;
    const outstanding = unpaidByTenancy.get(tenancy.id) || 0;
    if (params.reminderType !== 'rent_upcoming' && outstanding <= 0) continue;

    const dueDay = tenancy.rentDueDay || params.settings?.defaultRentDueDay || 1;
    const recipients = tenancy.linkedUserIds.length > 0 ? tenancy.linkedUserIds : [params.actor.uid];
    for (const uid of recipients) {
      const id = slugId('NTF');
      try {
        const title =
          params.reminderType === 'rent_overdue'
            ? `Overdue Rent Notice — Unit ${tenancy.unitCode}`
            : params.reminderType === 'rent_upcoming'
            ? `Upcoming Rent Reminder — Unit ${tenancy.unitCode}`
            : `Rent Due Reminder — Unit ${tenancy.unitCode}`;
        const message =
          params.reminderType === 'rent_upcoming'
            ? `Reminder (${params.settings?.reminderDaysBefore ?? 3} days prior): monthly rent of KSh ${tenancy.agreedRent.toLocaleString()} for ${tenancy.propertyName} (${tenancy.unitCode}) is due on day ${dueDay}.`
            : `Joint tenancy balance of KSh ${outstanding.toLocaleString()} is pending for ${tenancy.propertyName} (${tenancy.unitCode}). Due day: ${dueDay} of month.`;

        await setDoc(doc(db, 'notifications', id), {
          id,
          recipientUid: uid,
          recipientName: tenancy.tenantNames.join(', '),
          propertyId: tenancy.propertyId,
          tenancyId: tenancy.id,
          channel: 'in_app',
          type: params.reminderType,
          title,
          message,
          status: 'sent',
          createdAt: serverTimestamp(),
        });
        sentCount += 1;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
      }
    }
  }

  if (sentCount > 0) {
    await writeAudit({
      actor: params.actor,
      action: 'RENT_REMINDERS_SENT',
      entityType: 'notification',
      entityId: currentRentPeriod(),
      propertyId: params.tenancies[0]?.propertyId || '',
      summary: `Queued ${sentCount} ${params.reminderType} reminder notifications`,
    });
  }

  return sentCount;
}

export async function fetchMpesaCallbackDiagnostics(): Promise<{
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
}> {
  const token = await auth.currentUser?.getIdToken();
  const [healthRes, logsRes] = await Promise.all([
    fetch('/api/v1/health'),
    fetch('/api/v1/mpesa/callback-logs', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
  ]);
  const health = healthRes.ok
    ? ((await healthRes.json()) as { status: string; darajaMode: string; timestamp: string })
    : { status: 'unknown', darajaMode: 'sandbox', timestamp: '' };
  const logsJson = logsRes.ok
    ? ((await logsRes.json()) as {
        logs?: Array<{
          id: string;
          checkoutRequestId: string;
          mpesaReceiptNumber: string;
          resultCode: number;
          outcome: 'processed' | 'duplicate_ignored' | 'rejected';
          detail: string;
          receivedAt: string;
        }>;
      })
    : { logs: [] };
  return { health, logs: logsJson.logs || [] };
}

export async function markNotificationRead(notificationId: string) {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      status: 'read',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

// =============================================================================
// Portfolio Sample Seed (Idempotent Admin Action — Section 7.1 & 7.2 Examples)
// =============================================================================
export async function seedSamplePortfolio(actor: UserProfile): Promise<{ seeded: boolean; message: string }> {
  const existingProp = await getDoc(doc(db, 'properties', 'PROP-KILIMANI-01'));
  if (existingProp.exists()) {
    return { seeded: false, message: 'Sample portfolio is already populated.' };
  }

  const period = currentRentPeriod();
  const batch = writeBatch(db);

  // 1. Properties
  batch.set(doc(db, 'properties', 'PROP-KILIMANI-01'), {
    id: 'PROP-KILIMANI-01',
    name: 'Kilimani Acacia Residences',
    propertyCode: 'KLM-01',
    location: 'Kilimani, Nairobi',
    address: 'Argwings Kodhek Rd, Kilimani, Nairobi',
    description: 'Modern residential apartments and shared suites with 24/7 borehole water, backup solar power, and secure courtyard parking.',
    contactPhone: '+254 712 345 678',
    contactEmail: 'lettings@makazi.co.ke',
    imageUrl: '/src/assets/images/hero_modern_apartments_1796702294022.jpg',
    status: 'active',
    isPublished: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'properties', 'PROP-WESTLANDS-02'), {
    id: 'PROP-WESTLANDS-02',
    name: 'Westlands Courtyard & Suites',
    propertyCode: 'WST-02',
    location: 'Westlands, Nairobi',
    address: 'Rhapta Road, Westlands, Nairobi',
    description: 'Mixed-use residential studios and ground-floor commercial suites situated minutes from Nairobi Expressway.',
    contactPhone: '+254 722 890 112',
    contactEmail: 'westlands@makazi.co.ke',
    imageUrl: '/src/assets/images/unit_commercial_space_1796702295102.jpg',
    status: 'active',
    isPublished: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. Buildings
  batch.set(doc(db, 'buildings', 'BLD-KLM-A'), {
    id: 'BLD-KLM-A',
    propertyId: 'PROP-KILIMANI-01',
    name: 'Block A — North Wing',
    buildingCode: 'BLK-A',
    floors: 5,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'buildings', 'BLD-WST-1'), {
    id: 'BLD-WST-1',
    propertyId: 'PROP-WESTLANDS-02',
    name: 'Main Courtyard Block',
    buildingCode: 'MCB-1',
    floors: 4,
    createdAt: serverTimestamp(),
  });

  // 3. Units (2 vacant & published for Public Site, 2 occupied)
  batch.set(doc(db, 'units', 'UNIT-KLM-A101'), {
    id: 'UNIT-KLM-A101',
    propertyId: 'PROP-KILIMANI-01',
    propertyName: 'Kilimani Acacia Residences',
    propertyLocation: 'Kilimani, Nairobi',
    buildingId: 'BLD-KLM-A',
    buildingName: 'Block A — North Wing',
    unitCode: 'A-101',
    title: 'Sunlit 1-Bedroom Residence with Oak Finishes',
    category: '1 Bedroom',
    defaultRent: 38000,
    depositPolicyMonths: 1,
    description: 'Spacious 1-bedroom apartment featuring floor-to-ceiling windows, open dining corner, and private balcony overlooking the courtyard.',
    imageUrl: '/src/assets/images/unit_one_bedroom_1796702295365.jpg',
    occupancyStatus: 'vacant',
    isPublished: true,
    activeTenancyId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'units', 'UNIT-KLM-A102'), {
    id: 'UNIT-KLM-A102',
    propertyId: 'PROP-KILIMANI-01',
    propertyName: 'Kilimani Acacia Residences',
    propertyLocation: 'Kilimani, Nairobi',
    buildingId: 'BLD-KLM-A',
    buildingName: 'Block A — North Wing',
    unitCode: 'A-102',
    title: 'Shared 2-Bedroom Joint Suite (Block A)',
    category: '2 Bedroom',
    defaultRent: 12000,
    depositPolicyMonths: 1,
    description: 'Joint tenancy unit occupied by three co-tenants under one tenancy-level rent obligation (SRS Section 7.1 reference case).',
    imageUrl: '/src/assets/images/unit_two_bedroom_1796702296506.jpg',
    occupancyStatus: 'occupied',
    isPublished: false,
    activeTenancyId: 'TEN-SHARED-71',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'units', 'UNIT-WST-B204'), {
    id: 'UNIT-WST-B204',
    propertyId: 'PROP-WESTLANDS-02',
    propertyName: 'Westlands Courtyard & Suites',
    propertyLocation: 'Westlands, Nairobi',
    buildingId: 'BLD-WST-1',
    buildingName: 'Main Courtyard Block',
    unitCode: 'B-204',
    title: 'Modern Studio Bedsitter with Built-In Study',
    category: 'Bedsitter',
    defaultRent: 22000,
    depositPolicyMonths: 1,
    description: 'Thoughtfully laid out studio bedsitter with timber kitchenette, study workspace, and high-speed fiber readiness.',
    imageUrl: '/src/assets/images/unit_bedsitter_studio_1796702295130.jpg',
    occupancyStatus: 'vacant',
    isPublished: true,
    activeTenancyId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'units', 'UNIT-WST-G01'), {
    id: 'UNIT-WST-G01',
    propertyId: 'PROP-WESTLANDS-02',
    propertyName: 'Westlands Courtyard & Suites',
    propertyLocation: 'Westlands, Nairobi',
    buildingId: 'BLD-WST-1',
    buildingName: 'Main Courtyard Block',
    unitCode: 'G-01',
    title: 'Ground-Floor Commercial Retail & Studio Suite',
    category: 'Commercial',
    defaultRent: 65000,
    depositPolicyMonths: 1,
    description: 'Street-facing glass storefront commercial space suitable for architectural offices, pharmacy, or boutique retail.',
    imageUrl: '/src/assets/images/unit_commercial_space_1796702295102.jpg',
    occupancyStatus: 'vacant',
    isPublished: true,
    activeTenancyId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 4. Tenants (3 co-tenants for Section 7.1 Shared Tenancy example + 1 past tenant for Section 7.2 Deposit example)
  batch.set(doc(db, 'tenants', 'TNT-AMINA-01'), {
    id: 'TNT-AMINA-01',
    userId: actor.uid,
    propertyId: 'PROP-KILIMANI-01',
    fullName: 'Amina Wanjiku',
    email: 'amina.wanjiku@example.co.ke',
    phone: '+254 711 223 344',
    identificationRef: 'ID-29481022',
    emergencyContact: 'Grace Wanjiku (+254 722 100 200)',
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tenants', 'TNT-BRIAN-02'), {
    id: 'TNT-BRIAN-02',
    userId: '',
    propertyId: 'PROP-KILIMANI-01',
    fullName: 'Brian Ochieng',
    email: 'brian.ochieng@example.co.ke',
    phone: '+254 723 445 566',
    identificationRef: 'ID-31092411',
    emergencyContact: 'Peter Ochieng (+254 733 210 987)',
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tenants', 'TNT-FAITH-03'), {
    id: 'TNT-FAITH-03',
    userId: '',
    propertyId: 'PROP-KILIMANI-01',
    fullName: 'Faith Mutua',
    email: 'faith.mutua@example.co.ke',
    phone: '+254 790 667 788',
    identificationRef: 'ID-33819204',
    emergencyContact: 'Samuel Mutua (+254 720 441 122)',
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 5. Shared Tenancy (Section 7.1: 3 tenants, KSh 12,000/mo, KSh 3,000 + KSh 2,000 paid = KSh 7,000 balance)
  batch.set(doc(db, 'tenancies', 'TEN-SHARED-71'), {
    id: 'TEN-SHARED-71',
    propertyId: 'PROP-KILIMANI-01',
    propertyName: 'Kilimani Acacia Residences',
    unitId: 'UNIT-KLM-A102',
    unitCode: 'A-102',
    buildingName: 'Block A — North Wing',
    startDate: `${period}-01`,
    endDate: '2027-11-30',
    agreedRent: 12000,
    rentDueDay: 1,
    depositAmount: 12000,
    balanceModel: 'JOINT',
    status: 'active',
    tenantIds: ['TNT-AMINA-01', 'TNT-BRIAN-02', 'TNT-FAITH-03'],
    linkedUserIds: [actor.uid],
    tenantNames: ['Amina Wanjiku', 'Brian Ochieng', 'Faith Mutua'],
    termsNotes: 'Joint tenancy liability: co-tenants are collectively responsible for the single KSh 12,000 monthly rent obligation.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Rent Charge for TEN-SHARED-71: KSh 12,000, KSh 5,000 allocated, KSh 7,000 remaining
  const chargeId = `TEN-SHARED-71_${period}`;
  batch.set(doc(db, 'rent_charges', chargeId), {
    id: chargeId,
    tenancyId: 'TEN-SHARED-71',
    propertyId: 'PROP-KILIMANI-01',
    unitId: 'UNIT-KLM-A102',
    period,
    dueDate: `${period}-01`,
    amount: 12000,
    allocatedAmount: 5000,
    balance: 7000,
    status: 'partial',
    linkedUserIds: [actor.uid],
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Payment 1: KSh 3,000 by Amina Wanjiku (M-Pesa)
  batch.set(doc(db, 'payments', 'PAY-SEED-01'), {
    id: 'PAY-SEED-01',
    tenancyId: 'TEN-SHARED-71',
    propertyId: 'PROP-KILIMANI-01',
    unitId: 'UNIT-KLM-A102',
    paidByName: 'Amina Wanjiku',
    amount: 3000,
    allocatedAmount: 3000,
    unallocatedAmount: 0,
    method: 'mpesa',
    status: 'confirmed',
    reference: 'UK94A2B7C1',
    checkoutRequestId: 'ws_CO_SEED_001',
    mpesaReceiptNumber: 'UK94A2B7C1',
    phoneNumber: '254711223344',
    receiptNumber: 'RCT-2026-100411',
    recordedBy: actor.uid,
    recordedByName: actor.fullName,
    reversalReason: '',
    linkedUserIds: [actor.uid],
    receivedAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'payment_allocations', 'ALLOC-SEED-01'), {
    id: 'ALLOC-SEED-01',
    paymentId: 'PAY-SEED-01',
    rentChargeId: chargeId,
    tenancyId: 'TEN-SHARED-71',
    propertyId: 'PROP-KILIMANI-01',
    allocatedAmount: 3000,
    linkedUserIds: [actor.uid],
    createdAt: serverTimestamp(),
  });

  // Payment 2: KSh 2,000 by Brian Ochieng (Cash)
  batch.set(doc(db, 'payments', 'PAY-SEED-02'), {
    id: 'PAY-SEED-02',
    tenancyId: 'TEN-SHARED-71',
    propertyId: 'PROP-KILIMANI-01',
    unitId: 'UNIT-KLM-A102',
    paidByName: 'Brian Ochieng',
    amount: 2000,
    allocatedAmount: 2000,
    unallocatedAmount: 0,
    method: 'cash',
    status: 'confirmed',
    reference: 'CASH-KLM-882',
    checkoutRequestId: '',
    mpesaReceiptNumber: '',
    phoneNumber: '',
    receiptNumber: 'RCT-2026-100412',
    recordedBy: actor.uid,
    recordedByName: actor.fullName,
    reversalReason: '',
    linkedUserIds: [actor.uid],
    receivedAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'payment_allocations', 'ALLOC-SEED-02'), {
    id: 'ALLOC-SEED-02',
    paymentId: 'PAY-SEED-02',
    rentChargeId: chargeId,
    tenancyId: 'TEN-SHARED-71',
    propertyId: 'PROP-KILIMANI-01',
    allocatedAmount: 2000,
    linkedUserIds: [actor.uid],
    createdAt: serverTimestamp(),
  });

  // 6. Deposit Ledger (Section 7.2: KSh 12,000 deposit, KSh 2,000 documented deduction = KSh 10,000 refundable)
  batch.set(doc(db, 'deposits', 'TEN-SHARED-71'), {
    id: 'TEN-SHARED-71',
    tenancyId: 'TEN-SHARED-71',
    propertyId: 'PROP-KILIMANI-01',
    unitId: 'UNIT-KLM-A102',
    requiredAmount: 12000,
    receivedAmount: 12000,
    deductedAmount: 2000,
    refundedAmount: 0,
    refundableBalance: 10000,
    status: 'held',
    linkedUserIds: [actor.uid],
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'deposit_transactions', 'DTX-SEED-01'), {
    id: 'DTX-SEED-01',
    depositId: 'TEN-SHARED-71',
    tenancyId: 'TEN-SHARED-71',
    propertyId: 'PROP-KILIMANI-01',
    type: 'receipt',
    amount: 12000,
    reason: 'Initial security deposit (1 month agreed rent)',
    method: 'bank',
    reference: 'EFT-DEP-9012',
    actorId: actor.uid,
    actorName: actor.fullName,
    linkedUserIds: [actor.uid],
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'deposit_transactions', 'DTX-SEED-02'), {
    id: 'DTX-SEED-02',
    depositId: 'TEN-SHARED-71',
    tenancyId: 'TEN-SHARED-71',
    propertyId: 'PROP-KILIMANI-01',
    type: 'deduction',
    amount: 2000,
    reason: 'Approved door lock replacement & corridor fixture repair',
    method: 'internal',
    reference: 'DED-A102-01',
    actorId: actor.uid,
    actorName: actor.fullName,
    linkedUserIds: [actor.uid],
    createdAt: serverTimestamp(),
  });

  // 7. Sample Maintenance Request & Public Enquiry
  batch.set(doc(db, 'maintenance_requests', 'MNT-SEED-01'), {
    id: 'MNT-SEED-01',
    propertyId: 'PROP-KILIMANI-01',
    propertyName: 'Kilimani Acacia Residences',
    unitId: 'UNIT-KLM-A102',
    unitCode: 'A-102',
    tenancyId: 'TEN-SHARED-71',
    submittedByUid: actor.uid,
    submittedByName: 'Amina Wanjiku',
    title: 'Kitchen sink mixer tap low pressure',
    description: 'Hot water line at the kitchen sink has reduced flow since Tuesday morning.',
    priority: 'medium',
    status: 'in_progress',
    assignedToUid: '',
    assignedToName: 'Kamau Plumbing Services',
    resolutionNotes: 'Technician scheduled to replace valve cartridge.',
    linkedUserIds: [actor.uid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'enquiries', 'ENQ-SEED-01'), {
    id: 'ENQ-SEED-01',
    propertyId: 'PROP-KILIMANI-01',
    propertyName: 'Kilimani Acacia Residences',
    unitId: 'UNIT-KLM-A101',
    unitCode: 'A-101',
    visitorName: 'Daniel Kiprop',
    visitorContact: '+254 714 552 901',
    message: 'Interested in viewing Unit A-101 this Saturday at 11:00 AM. Is basement parking included?',
    status: 'new',
    responseNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'audit_logs', 'AUD-SEED-01'), {
    id: 'AUD-SEED-01',
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: 'PORTFOLIO_SEEDED',
    entityType: 'system',
    entityId: 'SEED-V1',
    propertyId: 'PROP-KILIMANI-01',
    summary: 'Initialized reference rental portfolio (Kilimani & Westlands) with shared tenancy and deposit ledger examples.',
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  return { seeded: true, message: 'Sample portfolio seeded successfully.' };
}
