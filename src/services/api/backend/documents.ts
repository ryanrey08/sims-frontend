/**
 * Transaction documents (config/documents.ts) on the SIMS backend: stock transfers, stock
 * adjustments, receiving reports, requisitions (issuance), stock returns, physical counts and the
 * four property documents. Each type maps its backend resource to the document engine's
 * TransactionDocument (fields, items, approval steps) and back.
 *
 * The engine's workflow (draft → pending → approved steps → posted) maps onto the backend's:
 * - submit: POST {id}/submit (receiving reports have no submit: a draft waits for inspection)
 * - approve, first step: POST {id}/approve (receiving: {id}/inspect)
 * - approve, last step: POST {id}/post (requisitions: {id}/issue)
 * - reject: POST {id}/return, which sends it back to its preparer as a draft
 *   (receiving reports cannot be returned: they are cancelled)
 * - cancel: POST {id}/cancel
 */
import type { BaseQueryApi } from "@reduxjs/toolkit/query/react";
import type { ApiError, ListParams, Paginated } from "@/types/api";
import type { ApprovalStep, DocumentItem, DocumentStatus, FieldValue, TransactionDocument } from "@/types/records";
import { getDocumentDef } from "@/config/documents";
import { todayISO } from "@/lib/utils/format";
import { getAll, getList, getOne, listQuery, nullable, pesos, request, send, summaryLabel, toId, toIntId, toPesos, unwrap, type QueryResult, type Summary } from "./client";

type Row = Record<string, unknown>;
type Fields = Record<string, FieldValue>;
interface Person {
  id: string;
  name: string;
}
interface Step {
  by: Person | null;
  at: string | null;
  remarks?: string | null;
  reason?: string | null;
}

export interface DocumentInput {
  date: string;
  fields: Fields;
  items: DocumentItem[];
  remarks?: string;
  submit: boolean;
}

type Action = "submit" | "approve" | "reject" | "cancel";

interface DocType {
  path: string;
  /** Header fields from the backend resource. */
  fields: (row: Row) => Fields;
  /** Display labels for reference fields. */
  labels?: (row: Row) => Record<string, string>;
  items: (row: Row) => DocumentItem[];
  body: (input: DocumentInput) => Record<string, unknown>;
  /** Backend field → form field, for validation errors. */
  errors: Record<string, string>;
  /** Screen filter → backend query parameter. */
  filters?: Record<string, string | ((value: string) => Record<string, unknown>)>;
  /** The body for the last step (post / issue), from the document. */
  finish: (api: BaseQueryApi, doc: Row, remarks?: string) => Promise<{ url: string; body: Record<string, unknown> } | { error: ApiError }>;
  /** The step name that ends the workflow: post or issue. */
  finishStep: "post" | "issue";
  /** Property documents share one endpoint: the kind to send and filter on. */
  kind?: string;
}

const str = (value: unknown) => (value === null || value === undefined ? "" : String(value));
const summary = (value: unknown) => value as Summary | null;
const label = (labels: readonly string[], value: unknown) => labels.find((option) => toKey(option) === value) ?? str(value);
const value = (labels: Record<string, string>, label: FieldValue) => (label === null || label === undefined ? undefined : (labels[String(label)] ?? undefined));
const toKey = (label: string) => label.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const invert = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k]));

/** Label ↔ value maps where the backend's names differ from the screen's options. */
const ADJUSTMENT_TYPES = { "Stock In (Add)": "increase", "Stock Out (Deduct)": "decrease" };
const ADJUSTMENT_REASONS = {
  "Inventory Count Variance": "inventory_count_variance",
  "Damaged / Expired": "damaged_or_expired",
  "Found Stock": "found_stock",
  "Data Entry Correction": "data_entry_correction",
  Others: "other",
};
const TRANSFER_TYPES = { "Inter-warehouse": "inter_warehouse", Replenishment: "replenishment", "Return to Main": "return_to_main", Relocation: "relocation" };
const RETURN_TYPES = { "From Office": "from_office", "To Supplier": "to_supplier" };
const RETURN_REASONS = { Excess: "excess", Unused: "unused", "Wrong Item": "wrong_item", Defective: "defective" };
const COUNT_TYPES = { "Full Count": "full", "Cycle Count": "cycle", "Spot Count": "spot" };
const PROPERTY_TRANSFER_TYPES = { Donation: "donation", Relocate: "relocation", Reassignment: "reassignment", Others: "other" };
const PROPERTY_RETURN_REASONS = { "Resignation / Retirement": "separation", "No Longer Needed": "no_longer_needed", "For Repair": "for_repair", Unserviceable: "unserviceable" };
const DISPOSAL_TYPES = {
  "Condemnation / Destruction": "condemnation",
  Sale: "sale",
  Transfer: "transfer",
  "Lost / Stolen": "lost_or_stolen",
  "Damaged / Destroyed": "damaged_or_destroyed",
};
const CONDITIONS = ["Serviceable", "For Repair", "Unserviceable"];
const RIS = "RIS – Requisition and Issue Slip";

const LINE_ERRORS = {
  "lines.*.item_id": "items.*.refId",
  "lines.*.property_id": "items.*.refId",
  "lines.*.quantity": "items.*.quantity",
  "lines.*.requested_quantity": "items.*.quantity",
  "lines.*.delivered_quantity": "items.*.receivedQty",
  "lines.*.ordered_quantity": "items.*.poQty",
  "lines.*.counted_quantity": "items.*.countedQty",
  "lines.*.unit_cost": "items.*.quantity",
  "lines.*.remarks": "items.*.remarks",
  "lines.*.condition": "items.*.condition",
  lines: "items",
  requested_on: "date",
  remarks: "remarks",
};

/** A stock line (item, quantity, remarks) as a document item. */
function stockItems(row: Row): DocumentItem[] {
  return ((row.lines as Row[] | undefined) ?? []).map((line) => {
    const item = summary(line.item);
    return {
      refId: toId(item?.id),
      quantity: Number(line.quantity ?? line.requested_quantity ?? 0),
      code: item?.code,
      description: item?.name,
      unit: summary(line.unit_of_measure)?.code,
      remarks: str(line.remarks) || undefined,
      available: line.stock_available === null || line.stock_available === undefined ? undefined : Number(line.stock_available),
    };
  });
}

const stockLines = (input: DocumentInput) =>
  input.items.map((item) => ({ item_id: toIntId(item.refId), quantity: Math.abs(Number(item.quantity) || 0), remarks: nullable(item.remarks) }));

const warehouseLabel = (row: Row) => ({ warehouseId: summaryLabel(summary(row.warehouse)) });

/** Posting a stock document: effective today. */
const postToday = async (_api: BaseQueryApi, doc: Row, remarks?: string) => ({ url: `${str(doc.__path)}/${str(doc.id)}/post`, body: { effective_on: todayISO(), remarks: remarks ?? null } });

/** The common stock-document filters. */
const STOCK_FILTERS = { warehouseId: "warehouse_id", status: (value: string) => statusQuery(value), from: "from", to: "to" };

const TYPES: Record<string, DocType> = {
  "stock-transfers": {
    path: "stock-transfers",
    fields: (row) => ({
      fromWarehouseId: toId(summary(row.from_warehouse)?.id),
      toWarehouseId: toId(summary(row.to_warehouse)?.id),
      requestedBy: (row.requested_by as Person | null)?.name ?? "",
      transferType: label(Object.keys(TRANSFER_TYPES), row.type),
      expectedDate: str(row.expected_on),
      referenceNo: str(row.reference_no),
    }),
    labels: (row) => ({ fromWarehouseId: summaryLabel(summary(row.from_warehouse)), toWarehouseId: summaryLabel(summary(row.to_warehouse)) }),
    items: stockItems,
    body: (input) => ({
      type: value(TRANSFER_TYPES, input.fields.transferType),
      from_warehouse_id: toIntId(input.fields.fromWarehouseId),
      to_warehouse_id: toIntId(input.fields.toWarehouseId),
      requested_on: input.date,
      expected_on: nullable(input.fields.expectedDate),
      reference_no: nullable(input.fields.referenceNo),
      remarks: nullable(input.remarks),
      lines: stockLines(input),
    }),
    errors: { ...LINE_ERRORS, type: "fields.transferType", from_warehouse_id: "fields.fromWarehouseId", to_warehouse_id: "fields.toWarehouseId", expected_on: "fields.expectedDate", reference_no: "fields.referenceNo" },
    filters: { fromWarehouseId: "from_warehouse_id", toWarehouseId: "to_warehouse_id", warehouseId: "warehouse_id", status: (value) => statusQuery(value), from: "from", to: "to" },
    finish: async (_api, doc, remarks) => ({ url: `stock-transfers/${str(doc.id)}/post`, body: { transferred_on: todayISO(), remarks: remarks ?? null } }),
    finishStep: "post",
  },
  "stock-adjustments": {
    path: "stock-adjustments",
    fields: (row) => ({
      adjustmentType: invert(ADJUSTMENT_TYPES)[str(row.type)] ?? str(row.type),
      referenceNo: str(row.reference_no),
      warehouseId: toId(summary(row.warehouse)?.id),
      reason: invert(ADJUSTMENT_REASONS)[str(row.reason)] ?? str(row.reason),
      description: str(row.description),
      preparedBy: (row.requested_by as Person | null)?.name ?? "",
      department: str(row.department),
    }),
    labels: warehouseLabel,
    items: stockItems,
    body: (input) => ({
      type: value(ADJUSTMENT_TYPES, input.fields.adjustmentType),
      reason: value(ADJUSTMENT_REASONS, input.fields.reason),
      description: nullable(input.fields.description),
      reference_no: nullable(input.fields.referenceNo),
      department: nullable(input.fields.department),
      warehouse_id: toIntId(input.fields.warehouseId),
      requested_on: input.date,
      lines: stockLines(input),
    }),
    errors: { ...LINE_ERRORS, type: "fields.adjustmentType", reason: "fields.reason", description: "fields.description", reference_no: "fields.referenceNo", department: "fields.department", warehouse_id: "fields.warehouseId" },
    filters: { ...STOCK_FILTERS, adjustmentType: (label) => ({ type: value(ADJUSTMENT_TYPES, label) }) },
    finish: postToday,
    finishStep: "post",
  },
  returns: {
    path: "stock-returns",
    fields: (row) => ({
      warehouseId: toId(summary(row.warehouse)?.id),
      returnType: invert(RETURN_TYPES)[str(row.type)] ?? "",
      supplierId: toId(summary(row.supplier)?.id),
      returnedBy: str(row.returned_by),
      office: str(row.returning_office),
      reason: invert(RETURN_REASONS)[str(row.reason)] ?? str(row.reason),
    }),
    labels: (row) => ({ ...warehouseLabel(row), supplierId: summary(row.supplier)?.name ?? "" }),
    items: stockItems,
    body: (input) => {
      const toSupplier = input.fields.returnType === "To Supplier";
      return {
        type: value(RETURN_TYPES, input.fields.returnType ?? "From Office"),
        reason: value(RETURN_REASONS, input.fields.reason),
        returned_by: toSupplier ? null : nullable(input.fields.returnedBy),
        returning_office: toSupplier ? null : nullable(input.fields.office),
        supplier_id: toSupplier ? toIntId(input.fields.supplierId) : null,
        remarks: nullable(input.remarks),
        warehouse_id: toIntId(input.fields.warehouseId),
        requested_on: input.date,
        lines: stockLines(input),
      };
    },
    errors: { ...LINE_ERRORS, type: "fields.returnType", reason: "fields.reason", returned_by: "fields.returnedBy", returning_office: "fields.office", supplier_id: "fields.supplierId", warehouse_id: "fields.warehouseId" },
    filters: STOCK_FILTERS,
    finish: async (_api, doc, remarks) => ({ url: `stock-returns/${str(doc.id)}/post`, body: { effective_on: todayISO(), remarks: remarks ?? null } }),
    finishStep: "post",
  },
  "physical-counts": {
    path: "physical-counts",
    fields: (row) => ({
      warehouseId: toId(summary(row.warehouse)?.id),
      countType: invert(COUNT_TYPES)[str(row.type)] ?? str(row.type),
      description: str(row.description),
      reference: str(row.reference_no),
      countedBy: str(row.counted_by),
    }),
    labels: warehouseLabel,
    items: (row) =>
      ((row.lines as Row[] | undefined) ?? []).map((line) => {
        const item = summary(line.item);
        const counted = line.counted_quantity === null || line.counted_quantity === undefined ? undefined : Number(line.counted_quantity);
        return {
          refId: toId(item?.id),
          // The engine shows the variance as the line's quantity.
          quantity: Number(line.difference ?? 0),
          systemQty: Number(line.recorded_quantity ?? 0),
          countedQty: counted,
          code: item?.code,
          description: item?.name,
          unit: summary(line.unit_of_measure)?.code,
          remarks: str(line.remarks) || undefined,
          locationId: toId(summary(line.location)?.id),
        };
      }),
    body: (input) => ({
      type: value(COUNT_TYPES, input.fields.countType),
      warehouse_id: toIntId(input.fields.warehouseId),
      requested_on: input.date,
      description: input.fields.description,
      counted_by: input.fields.countedBy,
      reference_no: nullable(input.fields.reference),
      remarks: nullable(input.remarks),
      lines: input.items.map((item) => ({
        item_id: toIntId(item.refId),
        warehouse_location_id: toIntId(item.locationId),
        counted_quantity: item.countedQty === undefined || Number.isNaN(Number(item.countedQty)) ? null : Number(item.countedQty),
        remarks: nullable(item.remarks),
      })),
    }),
    errors: { ...LINE_ERRORS, type: "fields.countType", warehouse_id: "fields.warehouseId", description: "fields.description", counted_by: "fields.countedBy", reference_no: "fields.reference" },
    filters: STOCK_FILTERS,
    finish: async (_api, doc, remarks) => ({ url: `physical-counts/${str(doc.id)}/post`, body: { effective_on: todayISO(), remarks: remarks ?? null } }),
    finishStep: "post",
  },
  receiving: {
    path: "receiving-reports",
    fields: (row) => ({
      supplierId: toId(summary(row.supplier)?.id),
      poNumber: str(row.purchase_order_number),
      poDate: str(row.purchase_order_date),
      invoiceNo: str(row.invoice_number),
      warehouseId: toId(summary(row.warehouse)?.id),
      fundCluster: str(row.fund_cluster),
      inspectedBy: (row.inspection as Step | null)?.by?.name ?? "",
    }),
    labels: (row) => ({ ...warehouseLabel(row), supplierId: summary(row.supplier)?.name ?? "" }),
    items: (row) =>
      ((row.lines as Row[] | undefined) ?? []).map((line) => {
        const item = summary(line.item);
        const delivered = Number(line.delivered_quantity ?? 0);
        const accepted = line.accepted_quantity === null || line.accepted_quantity === undefined ? delivered : Number(line.accepted_quantity);
        return {
          refId: toId(item?.id),
          quantity: accepted,
          poQty: line.ordered_quantity === null || line.ordered_quantity === undefined ? undefined : Number(line.ordered_quantity),
          receivedQty: delivered,
          rejectedQty: line.rejected_quantity === null || line.rejected_quantity === undefined ? delivered - accepted : Number(line.rejected_quantity),
          unitCost: pesos(line.unit_cost),
          code: item?.code,
          description: item?.name,
          unit: summary(line.unit_of_measure)?.code,
          remarks: str(line.remarks || line.rejection_reason) || undefined,
        };
      }),
    body: (input) => ({
      supplier_id: toIntId(input.fields.supplierId),
      warehouse_id: toIntId(input.fields.warehouseId),
      purchase_order_number: input.fields.poNumber,
      purchase_order_date: nullable(input.fields.poDate),
      invoice_number: nullable(input.fields.invoiceNo),
      fund_cluster: nullable(input.fields.fundCluster),
      received_on: input.date,
      remarks: nullable(input.remarks),
      lines: input.items.map((item) => ({
        item_id: toIntId(item.refId),
        ordered_quantity: item.poQty ?? null,
        delivered_quantity: item.receivedQty ?? item.quantity,
        unit_cost: toPesos(item.unitCost),
        remarks: nullable(item.remarks),
      })),
    }),
    errors: {
      ...LINE_ERRORS,
      supplier_id: "fields.supplierId",
      warehouse_id: "fields.warehouseId",
      purchase_order_number: "fields.poNumber",
      purchase_order_date: "fields.poDate",
      invoice_number: "fields.invoiceNo",
      fund_cluster: "fields.fundCluster",
      received_on: "date",
    },
    filters: { warehouseId: "warehouse_id", supplierId: "supplier_id", status: (value) => receivingStatusQuery(value), from: "from", to: "to" },
    finish: async (_api, doc) => ({ url: `receiving-reports/${str(doc.id)}/post`, body: {} }),
    finishStep: "post",
  },
  issuances: {
    path: "requisitions",
    fields: (row) => ({
      issuanceType: RIS,
      office: str(row.requesting_office),
      neededOn: str(row.needed_on),
      responsibilityCenterCode: str(row.responsibility_center_code),
      fundCluster: str(row.fund_cluster),
      warehouseId: toId(summary(row.warehouse)?.id),
      purpose: str(row.purpose),
      requestedBy: (row.requested_by as Person | null)?.name ?? "",
      approvedBy: (row.approval as Step | null)?.by?.name ?? "",
    }),
    labels: warehouseLabel,
    items: (row) =>
      ((row.lines as Row[] | undefined) ?? []).map((line) => {
        const item = summary(line.item);
        const issued = line.issued_quantity;
        const approved = line.approved_quantity;
        return {
          refId: toId(item?.id),
          quantity: Number(issued ?? approved ?? line.requested_quantity ?? 0),
          requestedQty: Number(line.requested_quantity ?? 0),
          code: item?.code,
          description: item?.name,
          unit: summary(line.unit_of_measure)?.code,
          remarks: str(line.remarks || line.shortfall_reason || line.approval_reason) || undefined,
          available: line.stock_available === null || line.stock_available === undefined ? undefined : Number(line.stock_available),
        };
      }),
    body: (input) => ({
      warehouse_id: toIntId(input.fields.warehouseId),
      requesting_office: input.fields.office,
      responsibility_center_code: nullable(input.fields.responsibilityCenterCode),
      fund_cluster: nullable(input.fields.fundCluster),
      purpose: input.fields.purpose,
      requested_on: input.date,
      needed_on: nullable(input.fields.neededOn),
      remarks: nullable(input.remarks),
      lines: input.items.map((item) => ({ item_id: toIntId(item.refId), requested_quantity: Number(item.quantity) || 0, remarks: nullable(item.remarks) })),
    }),
    errors: {
      ...LINE_ERRORS,
      warehouse_id: "fields.warehouseId",
      requesting_office: "fields.office",
      responsibility_center_code: "fields.responsibilityCenterCode",
      fund_cluster: "fields.fundCluster",
      purpose: "fields.purpose",
      needed_on: "fields.neededOn",
    },
    filters: { warehouseId: "warehouse_id", status: (value) => requisitionStatusQuery(value), from: "from", to: "to" },
    finish: issueBody,
    finishStep: "issue",
  },
  ...propertyTypes(),
};

/** The four property documents share /property-documents, told apart by `kind`. */
function propertyTypes(): Record<string, DocType> {
  const base = (kind: string, fields: DocType["fields"], details: (input: DocumentInput) => Record<string, unknown>, errors: Record<string, string>, labels?: DocType["labels"]): DocType => ({
    path: "property-documents",
    kind,
    fields,
    labels,
    items: (row) =>
      ((row.lines as Row[] | undefined) ?? []).map((line) => {
        const property = line.property as { id: number; property_no: string; description: string; condition: string } | undefined;
        return {
          refId: toId(property?.id),
          quantity: 1,
          unitCost: pesos(line.unit_cost),
          condition: label(CONDITIONS, line.condition ?? property?.condition) || undefined,
          code: property?.property_no,
          description: property?.description,
          unit: "unit",
          remarks: str(line.remarks) || undefined,
        };
      }),
    body: (input) => ({
      kind,
      requested_on: input.date,
      remarks: nullable(input.remarks),
      ...details(input),
      lines: input.items.map((item) => ({
        property_id: toIntId(item.refId),
        condition: item.condition ? toKey(String(item.condition)) : null,
        remarks: nullable(item.remarks),
      })),
    }),
    errors: { ...LINE_ERRORS, ...errors },
    filters: {
      status: (value) => statusQuery(value),
      employeeId: "employee_id",
      from: "from",
      to: "to",
    },
    finish: async (_api, doc, remarks) => ({ url: `property-documents/${str(doc.id)}/post`, body: { effective_on: todayISO(), remarks: remarks ?? null } }),
    finishStep: "post",
  });
  const employee = (row: Row, key: "from_employee" | "to_employee") => row[key] as (Summary & { position: string }) | null;
  const employeeLabel = (person: (Summary & { position: string }) | null) => (person ? `${person.name} — ${person.position}` : "");
  const details = (row: Row) => (row.details ?? {}) as Record<string, unknown>;
  return {
    "property-assignments": base(
      "property_assignment",
      (row) => ({ employeeId: toId(employee(row, "to_employee")?.id), formType: str(details(row).form).toUpperCase(), fundCluster: str(details(row).fund_cluster) }),
      (input) => ({ to_employee_id: toIntId(input.fields.employeeId), form: str(input.fields.formType).toLowerCase() || null, fund_cluster: nullable(input.fields.fundCluster) }),
      { to_employee_id: "fields.employeeId", form: "fields.formType", fund_cluster: "fields.fundCluster" },
      (row) => ({ employeeId: employeeLabel(employee(row, "to_employee")) }),
    ),
    "property-transfers": base(
      "property_transfer",
      (row) => ({
        fromEmployeeId: toId(employee(row, "from_employee")?.id),
        toEmployeeId: toId(employee(row, "to_employee")?.id),
        transferType: invert(PROPERTY_TRANSFER_TYPES)[str(details(row).transfer_type)] ?? "",
        reason: str(details(row).reason),
      }),
      (input) => ({
        from_employee_id: toIntId(input.fields.fromEmployeeId),
        to_employee_id: toIntId(input.fields.toEmployeeId),
        transfer_type: value(PROPERTY_TRANSFER_TYPES, input.fields.transferType),
        reason: input.fields.reason,
      }),
      { from_employee_id: "fields.fromEmployeeId", to_employee_id: "fields.toEmployeeId", transfer_type: "fields.transferType", reason: "fields.reason" },
      (row) => ({ fromEmployeeId: employeeLabel(employee(row, "from_employee")), toEmployeeId: employeeLabel(employee(row, "to_employee")) }),
    ),
    "property-returns": base(
      "property_return",
      (row) => ({ employeeId: toId(employee(row, "from_employee")?.id), reason: invert(PROPERTY_RETURN_REASONS)[str(details(row).return_reason)] ?? "" }),
      (input) => ({ from_employee_id: toIntId(input.fields.employeeId), return_reason: value(PROPERTY_RETURN_REASONS, input.fields.reason) }),
      { from_employee_id: "fields.employeeId", return_reason: "fields.reason" },
      (row) => ({ employeeId: employeeLabel(employee(row, "from_employee")) }),
    ),
    "property-disposals": base(
      "property_disposal",
      (row) => ({
        disposalType: invert(DISPOSAL_TYPES)[str(details(row).disposal_type)] ?? "",
        appraisedValue: details(row).appraised_value === null || details(row).appraised_value === undefined ? null : pesos(details(row).appraised_value),
        inspectedBy: str(details(row).inspected_by),
      }),
      (input) => ({
        disposal_type: value(DISPOSAL_TYPES, input.fields.disposalType),
        appraised_value: input.fields.appraisedValue === null || input.fields.appraisedValue === "" ? null : toPesos(input.fields.appraisedValue),
        inspected_by: input.fields.inspectedBy,
      }),
      { disposal_type: "fields.disposalType", appraised_value: "fields.appraisedValue", inspected_by: "fields.inspectedBy" },
    ),
  };
}

// Status ------------------------------------------------------------------------------------

/** The engine's status filter to the backend's status. "pending" covers both waiting steps; the backend filters on one, so it is "submitted". */
function statusQuery(value: string): Record<string, unknown> {
  const map: Record<string, string> = { draft: "draft", pending: "submitted", "in-transit": "approved", approved: "approved", posted: "posted", completed: "posted", rejected: "rejected", cancelled: "cancelled", reversed: "reversed" };
  return map[value] ? { status: map[value] } : {};
}
function requisitionStatusQuery(value: string) {
  const map: Record<string, string> = { draft: "draft", pending: "submitted", approved: "approved", posted: "issued", rejected: "rejected", cancelled: "cancelled", reversed: "reversed" };
  return map[value] ? { status: map[value] } : {};
}
function receivingStatusQuery(value: string) {
  const map: Record<string, string> = { pending: "draft", approved: "inspected", posted: "posted", cancelled: "cancelled", reversed: "reversed" };
  return map[value] ? { status: map[value] } : {};
}

/**
 * The backend's status and steps as the engine's status and approval steps (two steps: approval,
 * then posting / issuing; for receiving, inspection then posting).
 */
function workflow(type: string, row: Row): { status: DocumentStatus; approvals: ApprovalStep[]; editable: boolean } {
  const roles = getDocumentDef(type)?.approvals ?? ["Approval", "Posting"];
  const backend = str(row.status);
  const first = (type === "receiving" ? row.inspection : row.approval) as Step | null;
  const last = (type === "receiving" ? row.posting : type === "issuances" ? row.issue : row.posting) as Step | null;
  const sentBack = row.return as Step | null;
  const cancelled = row.cancellation as Step | null;
  const done = (step: Step | null): Partial<ApprovalStep> => ({ by: step?.by?.name ?? null, at: step?.at ?? null, remarks: step?.remarks ?? null });

  const steps: ApprovalStep[] = [
    { role: roles[0], status: "waiting" },
    { role: roles[1] ?? "Posting", status: "waiting" },
  ];
  let status: DocumentStatus = "draft";
  let editable = false;
  if (type === "receiving") {
    // No submit step: a draft receiving report is waiting for inspection.
    if (backend === "draft") [status, editable, steps[0].status] = ["pending", true, "pending"];
    if (backend === "inspected") [status, steps[0], steps[1].status] = ["pending", { ...steps[0], ...done(first), status: "approved" }, "pending"];
  } else {
    if (backend === "draft") {
      editable = true;
      if (sentBack) [status, steps[0]] = ["rejected", { ...steps[0], status: "rejected", by: sentBack.by?.name ?? null, at: sentBack.at, remarks: sentBack.reason ?? null }];
    }
    if (backend === "submitted") [status, steps[0].status] = ["pending", "pending"];
    if (backend === "approved") [status, steps[0], steps[1].status] = ["pending", { ...steps[0], ...done(first), status: "approved" }, "pending"];
    // A rejection is final; the backend keeps who and why in `cancellation`.
    if (backend === "rejected") [status, steps[0]] = ["rejected", { ...steps[0], status: "rejected", by: cancelled?.by?.name ?? null, at: cancelled?.at ?? null, remarks: cancelled?.reason ?? null }];
  }
  if (backend === "posted" || backend === "issued") {
    status = "posted";
    steps[0] = { ...steps[0], ...done(first), status: "approved" };
    steps[1] = { ...steps[1], ...done(last), status: "approved" };
  }
  if (backend === "cancelled") status = "cancelled";
  if (backend === "reversed") {
    status = "reversed";
    steps[0] = { ...steps[0], ...done(first), status: "approved" };
    steps[1] = { ...steps[1], ...done(last), status: "approved" };
  }
  return { status, approvals: steps, editable };
}

function toDocument(type: string, def: DocType, row: Row): TransactionDocument {
  const items = def.items(row);
  const { status, approvals, editable } = workflow(type, row);
  const totalAmount =
    row.total_amount !== undefined ? pesos(row.total_amount) : row.total_cost !== undefined ? pesos(row.total_cost) : items.reduce((sum, item) => sum + (item.unitCost ?? 0) * Math.abs(item.quantity), 0);
  const requestedBy = (row.requested_by ?? row.created_by) as Person | null;
  return {
    id: toId(row.id),
    type,
    // The backend numbers a document when it is approved; until then it is known by its id.
    number: str(row.number) || `DRAFT-${toId(row.id).slice(-6).toUpperCase()}`,
    date: str(row.requested_on ?? row.received_on),
    status,
    editable,
    fields: def.fields(row),
    labels: def.labels?.(row),
    items,
    approvals,
    remarks: str(row.remarks) || undefined,
    createdBy: requestedBy?.name ?? "",
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    totalQuantity: row.lines ? items.reduce((sum, item) => sum + Math.abs(item.quantity), 0) : Number(row.units ?? 0) || undefined,
    totalAmount,
    cancellationReason: (row.cancellation as Step | null)?.reason ?? undefined,
    warnings: (row.warnings as { message: string }[] | undefined)?.map((warning) => warning.message),
  };
}

// Requisition issue: picks --------------------------------------------------------------------

interface LocationStock {
  location: Summary | null;
  quantity: number;
}

/**
 * The backend issues from storage locations ("picks"). The app picks for the issuer: each
 * approved line takes from the warehouse's locations in the order the backend lists them,
 * including stock not put in a location; a line the stock cannot cover is issued short.
 */
async function issueBody(api: BaseQueryApi, doc: Row, remarks?: string) {
  const warehouseId = summary(doc.warehouse)?.id;
  const lines = (doc.lines as Row[] | undefined) ?? [];
  const body: Record<string, unknown>[] = [];
  for (const line of lines) {
    const item = summary(line.item);
    const wanted = Number(line.approved_quantity ?? line.requested_quantity ?? 0);
    if (!item) continue;
    const stock = await getAll<LocationStock>(api, "inventory/stock", { group_by: "location", item_id: item.id, warehouse_id: warehouseId }, 2);
    if (stock.error) return stock;
    let left = wanted;
    const picks: { warehouse_location_id: number | null; quantity: number }[] = [];
    for (const row of stock.data) {
      if (left <= 0) break;
      const take = Math.min(left, Number(row.quantity));
      if (take > 0) picks.push({ warehouse_location_id: row.location ? Number(row.location.id) : null, quantity: take });
      left -= take;
    }
    body.push({ item_id: Number(item.id), picks, shortfall_reason: left > 0 ? "Not enough stock on hand when issued." : null });
  }
  return { url: `requisitions/${str(doc.id)}/issue`, body: { issued_on: todayISO(), remarks: remarks ?? null, lines: body } };
}

// API -----------------------------------------------------------------------------------------

export const hasDocumentType = (type: string) => type in TYPES;

async function fetchRow(api: BaseQueryApi, def: DocType, id: string): Promise<QueryResult<Row>> {
  const result = await getOne<Row>(api, `${def.path}/${id}`);
  return result.error ? result : { data: { ...result.data, __path: def.path } };
}

async function step(api: BaseQueryApi, def: DocType, id: string, name: string, body: Record<string, unknown>): Promise<QueryResult<Row>> {
  const result = await request<unknown>(api, { url: `${def.path}/${id}/${name}`, method: "POST", body }, { reason: "remarks", remarks: "remarks" });
  return result.error ? result : { data: unwrap<Row>(result.data) };
}

export const documents = {
  list(api: BaseQueryApi, type: string, params?: ListParams): Promise<QueryResult<Paginated<TransactionDocument>>> {
    const def = TYPES[type];
    const query = { ...listQuery(params, def.filters), ...(def.kind ? { kind: def.kind } : {}) };
    return getList<Row, TransactionDocument>(api, def.path, params, (row) => toDocument(type, def, row), query);
  },
  async get(api: BaseQueryApi, type: string, id: string): Promise<QueryResult<TransactionDocument>> {
    const def = TYPES[type];
    const result = await fetchRow(api, def, id);
    return result.error ? result : { data: toDocument(type, def, result.data) };
  },
  /** Create (POST) or edit a draft (PUT), then submit it when asked. */
  async save(api: BaseQueryApi, type: string, id: string | undefined, input: DocumentInput): Promise<QueryResult<TransactionDocument>> {
    const def = TYPES[type];
    const saved = await send<Row>(api, id ? "PUT" : "POST", id ? `${def.path}/${id}` : def.path, def.body(input), def.errors);
    if (saved.error) return saved;
    let row = saved.data;
    if (input.submit && type !== "receiving") {
      const submitted = await step(api, def, toId(row.id), "submit", {});
      if (submitted.error) return submitted;
      row = submitted.data;
    }
    return { data: toDocument(type, def, row) };
  },
  async action(api: BaseQueryApi, type: string, id: string, action: Action, remarks?: string): Promise<QueryResult<TransactionDocument>> {
    const def = TYPES[type];
    const current = await fetchRow(api, def, id);
    if (current.error) return current;
    const doc = current.data;
    const backend = str(doc.status);
    let result: QueryResult<Row>;
    if (action === "submit") {
      result = type === "receiving" ? { data: doc } : await step(api, def, id, "submit", {});
    } else if (action === "approve") {
      if (type === "receiving" && backend === "draft") {
        // Inspection: every delivered unit accepted unless the line says otherwise.
        const lines = ((doc.lines as Row[] | undefined) ?? []).map((line) => ({
          item_id: Number(summary(line.item)?.id),
          accepted_quantity: Number(line.accepted_quantity ?? line.delivered_quantity ?? 0),
          rejected_quantity: Number(line.rejected_quantity ?? 0),
          rejection_reason: line.rejection_reason ?? null,
        }));
        result = await step(api, def, id, "inspect", { inspected_on: todayISO(), remarks: remarks ?? null, lines });
      } else if (backend === "submitted" && type === "issuances") {
        const lines = ((doc.lines as Row[] | undefined) ?? []).map((line) => ({ item_id: Number(summary(line.item)?.id), approved_quantity: Number(line.requested_quantity ?? 0) }));
        result = await step(api, def, id, "approve", { remarks: remarks ?? null, lines });
      } else if (backend === "submitted") {
        result = await step(api, def, id, "approve", { remarks: remarks ?? null });
      } else {
        const finish = await def.finish(api, doc, remarks);
        if ("error" in finish) return { error: finish.error };
        result = await step(api, def, id, def.finishStep, finish.body);
      }
    } else if (action === "reject") {
      // "Return to preparer": the backend sends it back as a draft. Receiving reports are cancelled instead.
      result = type === "receiving" ? await step(api, def, id, "cancel", { reason: remarks ?? "" }) : await step(api, def, id, "return", { reason: remarks ?? "" });
    } else {
      result = await step(api, def, id, "cancel", { reason: remarks || "Cancelled by the preparer." });
    }
    if (result.error) return result;
    // Step responses carry the document; read it again when one does not (e.g. 204).
    if (!result.data || !("id" in result.data)) {
      const fresh = await fetchRow(api, def, id);
      if (fresh.error) return fresh;
      return { data: toDocument(type, def, fresh.data) };
    }
    return { data: toDocument(type, def, result.data) };
  },
};
