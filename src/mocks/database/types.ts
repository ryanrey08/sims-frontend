import type {
  ActivityLog,
  AppNotification,
  Category,
  Product,
  PurchaseOrder,
  Requisition,
  StockLevel,
  StockMovement,
  Supplier,
  SystemSettings,
  Warehouse,
} from "@/types/models";
import type { MasterRecord, TransactionDocument } from "@/types/records";

/** Mock user row, shaped like the backend's users table (multi-role, is_active, no department). */
export interface MockUser {
  id: string;
  name: string;
  email: string;
  roleIds: string[];
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Mock role row, shaped like the backend's roles table. `key` marks built-in roles. */
export interface MockRole {
  id: string;
  key: "super_admin" | "admin" | null;
  name: string;
  description: string | null;
  permissions: string[];
  createdAt: string;
  updatedAt: string;
}

/** Shape of the in-browser mock database. Records are stored without derived fields. */
export interface MockDatabase {
  categories: Category[];
  products: Product[];
  suppliers: Supplier[];
  warehouses: Warehouse[];
  stockLevels: StockLevel[];
  movements: StockMovement[];
  purchaseOrders: PurchaseOrder[];
  requisitions: Requisition[];
  /** Master-data registries keyed by MASTER_DATA key (locations, units, employees, properties…). */
  masters: Record<string, MasterRecord[]>;
  /** Transaction documents of every DOCUMENTS type. */
  documents: TransactionDocument[];
  users: MockUser[];
  roles: MockRole[];
  settings: SystemSettings;
  notifications: AppNotification[];
  activities: ActivityLog[];
  /** Mock-only: demo passwords by email. Never used in real mode. */
  credentials: Record<string, string>;
  /** Mock-only: issued session tokens → user id. */
  sessions: Record<string, string>;
  /** Mock-only: issued password reset tokens → email. */
  resetTokens: Record<string, string>;
}
