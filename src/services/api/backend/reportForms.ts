/**
 * The Forms & Reports screens on the SIMS backend's read-only report routes (`/reports/...`,
 * `/inventory/...`, `/audit-trail`). Each backend report becomes the app's
 * ReportTable. The backend paginates its reports, so every page (up to 1,000 rows) is read.
 *
 * Forms with no list endpoint on the backend (it prints the RIS, RPCI and RPCPPE one document at
 * a time, and has no waste materials, valuation, stock aging or depreciation ledger reports) return
 * a clear "not available" message instead of demo data.
 */
import type { BaseQueryApi } from "@reduxjs/toolkit/query/react";
import type { FieldValue, ReportColumn, ReportTable } from "@/types/records";
import { getReportForm } from "@/config/reportForms";
import { formatDate } from "@/lib/utils/format";
import { BACKEND_MAX_PER_PAGE, getOne, notSupported, pesos, request, type LaravelPage, type QueryResult, type Summary } from "./client";
import { fromEnum } from "./enums";

type Filters = Record<string, string | undefined>;
type Row = Record<string, FieldValue>;

const MAX_PAGES = 10;

/** Every page of a paginated report, with the first page's `meta`. */
async function allPages<B>(api: BaseQueryApi, url: string, query: Record<string, unknown>): Promise<QueryResult<{ rows: B[]; meta: Record<string, unknown> }>> {
  const rows: B[] = [];
  let meta: Record<string, unknown> = {};
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await request<LaravelPage<B> & { meta?: Record<string, unknown> }>(api, { url, params: Object.fromEntries(Object.entries({ ...query, page, per_page: BACKEND_MAX_PER_PAGE } as Record<string, unknown>).filter(([, value]) => value !== undefined && value !== null && value !== "")) });
    if (result.error) return result;
    if (page === 1) meta = result.data.meta ?? {};
    rows.push(...(result.data.data ?? []));
    if (page >= Number(result.data.meta?.last_page ?? 1)) break;
  }
  return { data: { rows, meta } };
}

const name = (summary: Summary | null | undefined) => summary?.name ?? "";
const code = (summary: Summary | null | undefined) => summary?.code ?? "";
const col = (key: string, label: string, format?: ReportColumn["format"], align?: ReportColumn["align"]): ReportColumn => ({ key, label, format, align: align ?? (format === "number" || format === "currency" ? "right" : undefined) });
const period = (meta: Record<string, unknown>) => {
  const value = meta.period as { from?: string; to?: string } | undefined;
  return value?.from ? [{ label: "Period", value: `${formatDate(value.from)} – ${formatDate(value.to ?? value.from)}` }] : [];
};
const warehouseMeta = (meta: Record<string, unknown>) => [{ label: "Warehouse", value: (meta.warehouse as Summary | null)?.name ?? "All warehouses" }];
const dates = (filters: Filters) => ({ from: filters.from, to: filters.to });

function table(codeName: string, columns: ReportColumn[], rows: Row[], extra: Partial<ReportTable> = {}): ReportTable {
  return { code: codeName, title: getReportForm(codeName)?.title ?? codeName, columns, rows, ...extra };
}

// Report by report -----------------------------------------------------------------------

interface IarLine {
  receiving_report: { id: string; number: string | null };
  received_on: string;
  supplier: Summary | null;
  warehouse: Summary | null;
  purchase_order_number: string | null;
  item: Summary;
  unit_of_measure: Summary | null;
  accepted_quantity: number;
  unit_cost: string;
  amount: string;
}

async function iar(api: BaseQueryApi, filters: Filters): Promise<QueryResult<ReportTable>> {
  const result = await allPages<IarLine>(api, "reports/inspection-and-acceptance", { supplier_id: filters.supplierId, warehouse_id: filters.warehouseId, ...dates(filters) });
  if (result.error) return result;
  const totals = result.data.meta.totals as { quantity: number; amount: string } | undefined;
  return {
    data: table(
      "iar",
      [col("date", "Date", "date"), col("reference", "RR No."), col("supplier", "Supplier"), col("po", "PO No."), col("item", "Item"), col("unit", "Unit"), col("quantity", "Accepted", "number"), col("unitCost", "Unit Cost", "currency"), col("amount", "Amount", "currency")],
      result.data.rows.map((row) => ({
        date: row.received_on,
        reference: row.receiving_report.number ?? "",
        supplier: name(row.supplier),
        po: row.purchase_order_number ?? "",
        item: `${row.item.code} – ${row.item.name}`,
        unit: code(row.unit_of_measure),
        quantity: row.accepted_quantity,
        unitCost: pesos(row.unit_cost),
        amount: pesos(row.amount),
      })),
      { totals: totals ? { quantity: totals.quantity, amount: pesos(totals.amount) } : undefined },
    ),
  };
}

interface AccountableRow {
  item: Summary;
  unit_of_measure: Summary | null;
  beginning_balance: number;
  receipts: { total: number; received: number; returned_by_offices: number; adjustments: number; transfers: number };
  issues: { total: number; issued: number; returned_to_suppliers: number; adjustments: number; transfers: number };
  ending_balance: number;
}

async function raaf(api: BaseQueryApi, filters: Filters): Promise<QueryResult<ReportTable>> {
  const result = await allPages<AccountableRow>(api, "reports/accountable-forms", { warehouse_id: filters.warehouseId, ...dates(filters) });
  if (result.error) return result;
  return {
    data: table(
      "raaf",
      [col("item", "Accountable Form"), col("unit", "Unit"), col("beginning", "Beginning", "number"), col("received", "Received", "number"), col("receiptsOther", "Other Receipts", "number"), col("issued", "Issued", "number"), col("issuesOther", "Other Issues", "number"), col("ending", "Ending", "number")],
      result.data.rows.map((row) => ({
        item: `${row.item.code} – ${row.item.name}`,
        unit: code(row.unit_of_measure),
        beginning: row.beginning_balance,
        received: row.receipts.received,
        receiptsOther: row.receipts.total - row.receipts.received,
        issued: row.issues.issued,
        issuesOther: row.issues.total - row.issues.issued,
        ending: row.ending_balance,
      })),
      { meta: [...period(result.data.meta), ...warehouseMeta(result.data.meta)] },
    ),
  };
}

interface StockCardEntry {
  date: string;
  document: { type: string; id: string | number; number: string | null };
  is_reversal: boolean;
  office: string | null;
  receipt: { quantity: number; unit_cost: string | null; total_cost: string | null } | null;
  issue: { quantity: number } | null;
  balance: { quantity: number };
}

async function stockCard(api: BaseQueryApi, codeName: "stock-card" | "inventory-ledger", filters: Filters): Promise<QueryResult<ReportTable>> {
  const result = await allPages<StockCardEntry>(api, `reports/stock-cards/${filters.productId}`, { warehouse_id: filters.warehouseId, ...dates(filters) });
  if (result.error) return result;
  const meta = result.data.meta as { item?: Summary & { description?: string; unit_of_measure?: Summary | null }; opening_balance?: number; closing_balance?: number; totals?: { receipts: number; issues: number } };
  const costs = codeName === "inventory-ledger";
  const opening: Row = { date: "", reference: "Balance forward", office: "", receiptQty: null, issueQty: null, balance: meta.opening_balance ?? 0, ...(costs ? { unitCost: null, totalCost: null } : {}) };
  return {
    data: table(
      codeName,
      [
        col("date", "Date", "date"),
        col("reference", "Reference"),
        col("office", "Office / Party"),
        col("receiptQty", "Receipt Qty", "number"),
        ...(costs ? [col("unitCost", "Unit Cost", "currency"), col("totalCost", "Total Cost", "currency")] : []),
        col("issueQty", "Issue Qty", "number"),
        col("balance", "Balance Qty", "number"),
      ],
      [
        opening,
        ...result.data.rows.map((row) => ({
          date: row.date,
          reference: `${row.document.number ?? ""}${row.is_reversal ? " (reversal)" : ""}`,
          office: row.office ?? "",
          receiptQty: row.receipt?.quantity ?? null,
          ...(costs ? { unitCost: row.receipt?.unit_cost == null ? null : pesos(row.receipt.unit_cost), totalCost: row.receipt?.total_cost == null ? null : pesos(row.receipt.total_cost) } : {}),
          issueQty: row.issue?.quantity ?? null,
          balance: row.balance.quantity,
        })),
      ],
      {
        subtitle: meta.item ? `${meta.item.code} – ${meta.item.name}` : undefined,
        meta: [...period(result.data.meta), ...warehouseMeta(result.data.meta), { label: "Unit", value: meta.item?.unit_of_measure?.code ?? "" }],
        totals: { receiptQty: meta.totals?.receipts ?? 0, issueQty: meta.totals?.issues ?? 0, balance: meta.closing_balance ?? 0 },
      },
    ),
  };
}

interface LedgerEntry {
  date: string;
  document: { number: string | null };
  is_reversal: boolean;
  purchase_order_number: string | null;
  invoice_number: string | null;
  warehouse_code: string | null;
  delivered: { quantity: number; amount: string | null } | null;
  returned: { quantity: number; amount: string | null } | null;
  balance: string;
}

async function supplierLedger(api: BaseQueryApi, filters: Filters): Promise<QueryResult<ReportTable>> {
  const result = await allPages<LedgerEntry>(api, `reports/supplier-ledgers/${filters.supplierId}`, dates(filters));
  if (result.error) return result;
  const meta = result.data.meta as { supplier?: Summary & { tin?: string | null }; opening_balance?: string; closing_balance?: string };
  const money = (value: string | null | undefined) => (value == null ? null : pesos(value));
  return {
    data: table(
      "supplier-ledger",
      [col("date", "Date", "date"), col("reference", "Reference"), col("po", "PO No."), col("invoice", "Invoice No."), col("warehouse", "Warehouse"), col("delivered", "Delivered", "currency"), col("returned", "Returned", "currency"), col("balance", "Balance", "currency")],
      [
        { date: "", reference: "Balance forward", po: "", invoice: "", warehouse: "", delivered: null, returned: null, balance: money(meta.opening_balance) ?? 0 },
        ...result.data.rows.map((row) => ({
          date: row.date,
          reference: `${row.document.number ?? ""}${row.is_reversal ? " (reversal)" : ""}`,
          po: row.purchase_order_number ?? "",
          invoice: row.invoice_number ?? "",
          warehouse: row.warehouse_code ?? "",
          delivered: money(row.delivered?.amount),
          returned: row.returned?.amount == null ? null : Math.abs(pesos(row.returned.amount)),
          balance: pesos(row.balance),
        })),
      ],
      { subtitle: meta.supplier?.name, meta: [...period(result.data.meta), { label: "TIN", value: meta.supplier?.tin ?? "—" }] },
    ),
  };
}

interface IssuedLine {
  requisition: { number: string | null };
  issued_on: string | null;
  requesting_office: string | null;
  responsibility_center_code: string | null;
  item: Summary;
  unit_of_measure: Summary | null;
  quantity_issued: number;
}

async function rsmi(api: BaseQueryApi, filters: Filters): Promise<QueryResult<ReportTable>> {
  const result = await allPages<IssuedLine>(api, "reports/supplies-and-materials-issued", { warehouse_id: filters.warehouseId, ...dates(filters) });
  if (result.error) return result;
  const totals = result.data.meta.totals as { quantity?: number } | undefined;
  return {
    data: table(
      "rsmi",
      [col("ris", "RIS No."), col("date", "Issued On", "date"), col("office", "Office"), col("rcc", "Responsibility Center"), col("item", "Item"), col("unit", "Unit"), col("quantity", "Qty Issued", "number")],
      result.data.rows.map((row) => ({
        ris: row.requisition.number ?? "",
        date: row.issued_on,
        office: row.requesting_office ?? "",
        rcc: row.responsibility_center_code ?? "",
        item: `${row.item.code} – ${row.item.name}`,
        unit: code(row.unit_of_measure),
        quantity: row.quantity_issued,
      })),
      { meta: [...period(result.data.meta), ...warehouseMeta(result.data.meta)], totals: { quantity: totals?.quantity ?? 0 } },
    ),
  };
}

interface LowStockRow {
  item: Summary;
  category: Summary | null;
  unit_of_measure: Summary | null;
  preferred_supplier: Summary | null;
  stock_status: string;
  quantity: number;
  reorder_level: number;
  shortage: number;
  suggested_quantity: number;
}

async function lowStock(api: BaseQueryApi, codeName: "low-stock" | "reorder", filters: Filters): Promise<QueryResult<ReportTable>> {
  const result = await allPages<LowStockRow>(api, "inventory/low-stock", { warehouse_id: filters.warehouseId });
  if (result.error) return result;
  const reorder = codeName === "reorder";
  return {
    data: table(
      codeName,
      [
        col("item", "Item"),
        col("category", "Category"),
        col("unit", "Unit"),
        col("onHand", "On Hand", "number"),
        col("reorderLevel", "Reorder Level", "number"),
        ...(reorder ? [col("suggested", "Suggested Qty", "number"), col("supplier", "Preferred Supplier")] : [col("shortage", "Shortage", "number"), col("status", "Status", "status")]),
      ],
      result.data.rows.map((row) => ({
        item: `${row.item.code} – ${row.item.name}`,
        category: name(row.category),
        unit: code(row.unit_of_measure),
        onHand: row.quantity,
        reorderLevel: row.reorder_level,
        shortage: row.shortage,
        status: row.stock_status.replace(/_/g, "-"),
        suggested: row.suggested_quantity,
        supplier: name(row.preferred_supplier),
      })),
    ),
  };
}

interface Movement {
  type: string;
  item: Summary;
  unit_of_measure: Summary | null;
  warehouse: Summary;
  quantity: number;
  balance_after: number;
  source: { reference: string | null };
  posted_by: { name: string } | null;
  posted_at: string;
}

async function movementHistory(api: BaseQueryApi, filters: Filters): Promise<QueryResult<ReportTable>> {
  const result = await allPages<Movement>(api, "inventory/movements", { warehouse_id: filters.warehouseId, item_id: filters.productId, ...dates(filters) });
  if (result.error) return result;
  return {
    data: table(
      "movement-history",
      [col("date", "Date", "datetime"), col("reference", "Reference"), col("type", "Type"), col("item", "Item"), col("warehouse", "Warehouse"), col("quantity", "Quantity", "number"), col("balance", "Balance", "number"), col("by", "Posted By")],
      result.data.rows.map((row) => ({
        date: row.posted_at,
        reference: row.source.reference ?? "",
        type: fromEnum(row.type, []),
        item: `${row.item.code} – ${row.item.name}`,
        warehouse: row.warehouse.name,
        quantity: row.quantity,
        balance: row.balance_after,
        by: row.posted_by?.name ?? "",
      })),
    ),
  };
}

interface Accountable {
  name: string;
  position: string | null;
  office: string | null;
}
interface PropertyUnit {
  property: { property_no: string; description: string; serial_no: string | null };
  unit_of_measure: Summary | null;
  acquired_on: string;
  unit_cost: string;
}
interface PropertyFormLine extends PropertyUnit {
  property_document: { number: string | null };
  effective_on: string;
  from: Accountable | null;
  to: Accountable | null;
  condition: string;
  transfer_type: string | null;
  disposal_type: string | null;
  remarks: string | null;
}

const PROPERTY_FORMS: Record<string, { path: string; query?: Record<string, string> }> = {
  par: { path: "property-acknowledgements", query: { form: "par" } },
  ics: { path: "property-acknowledgements", query: { form: "ics" } },
  ptr: { path: "property-transfers" },
  iirup: { path: "unserviceable-property" },
  rlsddp: { path: "lost-and-damaged-property" },
};

async function propertyForm(api: BaseQueryApi, codeName: string, filters: Filters): Promise<QueryResult<ReportTable>> {
  const form = PROPERTY_FORMS[codeName];
  const result = await allPages<PropertyFormLine>(api, `reports/${form.path}`, { ...form.query, employee_id: filters.employeeId, ...dates(filters) });
  if (result.error) return result;
  const transfer = codeName === "ptr";
  const disposal = codeName === "iirup" || codeName === "rlsddp";
  return {
    data: table(
      codeName,
      [
        col("date", "Date", "date"),
        col("reference", "Document No."),
        col("propertyNo", "Property No."),
        col("description", "Description"),
        col("unit", "Unit"),
        col("unitCost", "Unit Cost", "currency"),
        ...(transfer ? [col("from", "From"), col("to", "To"), col("type", "Transfer Type")] : disposal ? [col("from", "Accountable Officer"), col("type", "Disposal")] : [col("to", "Accountable Officer"), col("office", "Office")]),
        col("condition", "Condition"),
        col("remarks", "Remarks"),
      ],
      result.data.rows.map((row) => ({
        date: row.effective_on,
        reference: row.property_document.number ?? "",
        propertyNo: row.property.property_no,
        description: row.property.description + (row.property.serial_no ? ` (S/N ${row.property.serial_no})` : ""),
        unit: code(row.unit_of_measure),
        unitCost: pesos(row.unit_cost),
        from: row.from?.name ?? "",
        to: row.to?.name ?? "",
        office: row.to?.office ?? "",
        type: fromEnum(row.transfer_type ?? row.disposal_type ?? "", []),
        condition: fromEnum(row.condition, []),
        remarks: row.remarks ?? "",
      })),
    ),
  };
}

interface PropertyCard extends PropertyUnit {
  classification: Summary | null;
  custodian: Accountable | null;
  status: string;
  entries: { date: string; event: string; reference: { number: string | null }; is_reversal: boolean; receipt: { quantity: number } | null; issue: { quantity: number } | null; from: Accountable | null; to: Accountable | null; balance: number; amount: string | null; remarks: string | null }[];
}

async function propertyCard(api: BaseQueryApi, filters: Filters): Promise<QueryResult<ReportTable>> {
  const result = await getOne<PropertyCard>(api, `reports/property-cards/${filters.propertyId}`);
  if (result.error) return result;
  const card = result.data;
  return {
    data: table(
      "property-card",
      [col("date", "Date", "date"), col("event", "Event"), col("reference", "Reference"), col("receipt", "Receipt", "number"), col("issue", "Issue", "number"), col("from", "From"), col("to", "To"), col("balance", "Balance", "number"), col("amount", "Amount", "currency"), col("remarks", "Remarks")],
      card.entries.map((entry) => ({
        date: entry.date,
        event: fromEnum(entry.event, []) + (entry.is_reversal ? " (reversal)" : ""),
        reference: entry.reference.number ?? "",
        receipt: entry.receipt?.quantity ?? null,
        issue: entry.issue?.quantity ?? null,
        from: entry.from?.name ?? "",
        to: entry.to?.name ?? "",
        balance: entry.balance,
        amount: entry.amount == null ? null : pesos(entry.amount),
        remarks: entry.remarks ?? "",
      })),
      {
        subtitle: `${card.property.property_no} – ${card.property.description}`,
        meta: [
          { label: "Classification", value: name(card.classification) },
          { label: "Acquired", value: formatDate(card.acquired_on) },
          { label: "Unit Cost", value: `₱${pesos(card.unit_cost).toLocaleString("en-PH", { minimumFractionDigits: 2 })}` },
          { label: "Custodian", value: card.custodian?.name ?? "Unassigned" },
        ],
      },
    ),
  };
}

interface AuditEntry {
  id: string;
  action: string;
  record: { type_label: string; reference: string | null; exists: boolean };
  user: { name: string | null } | null;
  created_at: string;
}

async function auditTrail(api: BaseQueryApi, filters: Filters): Promise<QueryResult<ReportTable>> {
  const result = await allPages<AuditEntry>(api, "audit-trail", dates(filters));
  if (result.error) return result;
  return {
    data: table(
      "audit-trail",
      [col("date", "Date & Time", "datetime"), col("user", "User"), col("action", "Action"), col("record", "Record"), col("reference", "Reference")],
      result.data.rows.map((row) => ({
        date: row.created_at,
        user: row.user?.name ?? "System",
        action: fromEnum(row.action, []),
        record: row.record.type_label,
        reference: `${row.record.reference ?? ""}${row.record.exists ? "" : " (deleted)"}`,
      })),
    ),
  };
}

const UNSUPPORTED: Record<string, string> = {
  ris: "The SIMS server prints the Requisition and Issue Slip one requisition at a time; open the requisition to print it",
  rpci: "The SIMS server prints the Report on the Physical Count of Inventories one count at a time; open the physical count to print it",
  rpcppe: "The SIMS server prints the Report on the Physical Count of Property one count at a time",
  wmr: "The Waste Materials Report",
  valuation: "Inventory valuation (the server does not report stock values)",
  "stock-aging": "The stock aging report",
  "ppe-ledger": "The PPE ledger card with depreciation (the server keeps no depreciation)",
};

export async function backendReportForm(api: BaseQueryApi, { code: formCode, filters }: { code: string; filters: Filters }): Promise<QueryResult<ReportTable>> {
  switch (formCode) {
    case "iar":
      return iar(api, filters);
    case "raaf":
      return raaf(api, filters);
    case "stock-card":
    case "inventory-ledger":
      return stockCard(api, formCode, filters);
    case "supplier-ledger":
      return supplierLedger(api, filters);
    case "rsmi":
      return rsmi(api, filters);
    case "low-stock":
    case "reorder":
      return lowStock(api, formCode, filters);
    case "movement-history":
      return movementHistory(api, filters);
    case "property-card":
      return propertyCard(api, filters);
    case "audit-trail":
      return auditTrail(api, filters);
    default:
      if (PROPERTY_FORMS[formCode]) return propertyForm(api, formCode, filters);
      return notSupported(UNSUPPORTED[formCode] ?? "This report");
  }
}

/** Reports the backend has no list endpoint for. The menu marks them. */
export const UNSUPPORTED_REPORT_FORMS = Object.keys(UNSUPPORTED);
