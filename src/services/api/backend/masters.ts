/**
 * The config-driven master-data registries (config/masterData.ts) that the SIMS backend serves:
 * warehouse locations, units of measure, item and property classifications, employees and the
 * property register. Each maps the backend's resource to the registry's field names and back.
 * Reference fields get a `<field>__label` for display, as the demo data does.
 */
import type { BaseQueryApi } from "@reduxjs/toolkit/query/react";
import type { ListParams, Paginated } from "@/types/api";
import type { FieldValue, MasterRecord } from "@/types/records";
import { PROPERTY_CATEGORIES } from "@/config/masterData";
import { getList, getOne, listQuery, nullable, pesos, remove, send, status, summaryLabel, toId, toIntId, toPesos, type QueryResult, type Summary } from "./client";
import { fromEnum, kebab, snake, toEnum } from "./enums";

type Row = Record<string, unknown>;
type Body = Record<string, FieldValue>;

interface Registry {
  path: string;
  toRecord: (row: Row) => MasterRecord;
  toBody: (body: Body) => Record<string, unknown>;
  /** Backend field → form field, for validation errors. */
  fields?: Record<string, string>;
  /** Screen filter → backend query parameter. */
  filters?: Record<string, string | ((value: string) => Record<string, unknown>)>;
}

const LOCATION_TYPES = ["Area", "Rack", "Bin", "Shelf", "Cold Storage"];
const PROPERTY_TYPES = ["Equipment", "Furniture", "Vehicle", "Building", "Other"];
const FUNDING_SOURCES = ["GAA", "Income", "Trust Fund", "Donation"];
const CONDITIONS = ["Serviceable", "For Repair", "Unserviceable"];

const str = (value: unknown) => (value === null || value === undefined ? "" : String(value));
const summary = (value: unknown) => value as Summary | null;
const stamps = (row: Row) => ({ createdAt: str(row.created_at), updatedAt: str(row.updated_at) });
const activeFilter = (value: string) => ({ is_active: value === "active" ? 1 : 0 });
const isActive = (body: Body) => body.status !== "inactive";

/** A simple coded record: code, name, description, active. */
function coded(path: string, extra: (row: Row) => Record<string, FieldValue> = () => ({})): Registry {
  return {
    path,
    toRecord: (row) => ({ id: toId(row.id), code: str(row.code), name: str(row.name), description: str(row.description), status: status(row.is_active), ...extra(row), ...stamps(row) }),
    toBody: (body) => ({ code: body.code, name: body.name, description: nullable(body.description), is_active: isActive(body) }),
    fields: { is_active: "status" },
    filters: { status: activeFilter },
  };
}

const REGISTRIES: Record<string, Registry> = {
  units: coded("master-data/units-of-measure"),
  "item-classifications": coded("master-data/item-classifications"),
  "property-classifications": coded("master-data/property-classifications"),
  employees: {
    path: "master-data/employees",
    toRecord: (row) => ({
      id: toId(row.id),
      employeeNo: str(row.code),
      name: str(row.name),
      position: str(row.position),
      office: str(row.office),
      email: str(row.email),
      status: status(row.is_active),
      ...stamps(row),
    }),
    toBody: (body) => ({ code: body.employeeNo, name: body.name, position: body.position, office: body.office, email: nullable(body.email), is_active: isActive(body) }),
    fields: { code: "employeeNo", is_active: "status" },
    filters: { status: activeFilter },
  },
  locations: {
    path: "master-data/warehouse-locations",
    toRecord: (row) => {
      const warehouse = summary(row.warehouse);
      const unit = summary(row.capacity_unit);
      return {
        id: toId(row.id),
        code: str(row.code),
        name: str(row.name),
        warehouseId: toId(warehouse?.id),
        warehouseId__label: summaryLabel(warehouse),
        type: fromEnum(str(row.type), LOCATION_TYPES),
        zone: str(row.zone),
        rack: str(row.rack),
        bin: str(row.bin),
        capacity: row.capacity === null || row.capacity === undefined ? null : Number(row.capacity),
        capacityUnitId: toId(unit?.id),
        capacityUnitId__label: unit?.code ?? "",
        uom: unit?.code ?? "",
        description: str(row.description),
        allowReceiving: Boolean(row.allow_receiving),
        allowIssuance: Boolean(row.allow_issuance),
        allowTransfer: Boolean(row.allow_transfer),
        allowPhysicalInventory: Boolean(row.allow_physical_inventory),
        defaultReceiving: Boolean(row.is_default_receiving),
        defaultIssuance: Boolean(row.is_default_issuance),
        status: status(row.is_active),
        ...stamps(row),
      };
    },
    toBody: (body) => ({
      warehouse_id: toIntId(body.warehouseId),
      code: body.code,
      name: body.name,
      type: body.type ? toEnum(String(body.type)) : undefined,
      zone: nullable(body.zone),
      rack: nullable(body.rack),
      bin: nullable(body.bin),
      capacity: body.capacity === null || body.capacity === "" ? null : Number(body.capacity),
      capacity_unit_id: toIntId(body.capacityUnitId),
      description: nullable(body.description),
      ...(body.allowReceiving === undefined
        ? {}
        : {
            allow_receiving: Boolean(body.allowReceiving),
            allow_issuance: Boolean(body.allowIssuance),
            allow_transfer: Boolean(body.allowTransfer),
            allow_physical_inventory: Boolean(body.allowPhysicalInventory),
            is_default_receiving: Boolean(body.defaultReceiving),
            is_default_issuance: Boolean(body.defaultIssuance),
          }),
      is_active: isActive(body),
    }),
    fields: {
      warehouse_id: "warehouseId",
      capacity_unit_id: "capacityUnitId",
      is_default_receiving: "defaultReceiving",
      is_default_issuance: "defaultIssuance",
      is_active: "status",
    },
    filters: { status: activeFilter, warehouseId: "warehouse_id", type: (value) => ({ type: toEnum(value) }) },
  },
  properties: {
    path: "master-data/properties",
    toRecord: (row) => {
      const classification = summary(row.classification);
      const unit = summary(row.unit_of_measure);
      const supplier = summary(row.supplier);
      const location = summary(row.location);
      const custodian = row.custodian as (Summary & { position: string; office: string }) | null;
      const lastChange = row.last_change as { document_id: string; kind: string; number: string | null; effective_on: string } | null;
      return {
        id: toId(row.id),
        propertyNo: str(row.property_no),
        description: str(row.description),
        category: fromEnum(str(row.category), PROPERTY_CATEGORIES),
        propertyType: fromEnum(str(row.type), PROPERTY_TYPES),
        classificationId: toId(classification?.id),
        classificationId__label: summaryLabel(classification),
        itemId: toId(summary(row.item)?.id),
        serialNo: str(row.serial_no),
        brand: str(row.brand),
        model: str(row.model),
        assetTag: str(row.asset_tag),
        unitOfMeasureId: toId(unit?.id),
        uom: unit?.code ?? "",
        acquisitionDate: str(row.acquired_on),
        acquisitionCost: pesos(row.acquisition_cost),
        accountabilityForm: str(row.accountability_form).toUpperCase(),
        supplierId: toId(supplier?.id),
        supplierId__label: supplier?.name ?? "",
        supplierName: supplier?.name ?? "",
        poNo: str(row.reference_no),
        fundingSource: fromEnum(str(row.funding_source), FUNDING_SOURCES),
        warrantyUntil: str(row.warranty_until),
        locationId: toId(location?.id),
        locationId__label: summaryLabel(location),
        department: str(row.department),
        accountableId: toId(custodian?.id),
        accountableId__label: custodian ? `${custodian.name} — ${custodian.position}` : "",
        custodianName: custodian?.name ?? "",
        custodianOffice: custodian?.office ?? "",
        condition: fromEnum(str(row.condition), CONDITIONS),
        flag: kebab(str(row.flag)),
        status: kebab(str(row.status)),
        lastDocument: lastChange?.number ?? "",
        lastDocumentKind: lastChange?.kind ?? "",
        lastDocumentId: lastChange?.document_id ?? "",
        lastChangedOn: lastChange?.effective_on ?? "",
        remarks: str(row.remarks),
        ...stamps(row),
      };
    },
    toBody: (body) => {
      const has = (name: string) => body[name] !== undefined;
      const unit = body.unitOfMeasureId ?? (/^\d+$/.test(str(body.uom)) ? body.uom : undefined);
      return {
        ...(str(body.propertyNo) ? { property_no: body.propertyNo } : {}),
        description: body.description,
        category: body.category ? toEnum(String(body.category)) : undefined,
        type: body.propertyType ? toEnum(String(body.propertyType)) : undefined,
        property_classification_id: toIntId(body.classificationId),
        unit_of_measure_id: toIntId(unit),
        serial_no: nullable(body.serialNo),
        asset_tag: nullable(body.assetTag),
        brand: nullable(body.brand),
        model: nullable(body.model),
        acquired_on: body.acquisitionDate,
        acquisition_cost: has("acquisitionCost") ? toPesos(body.acquisitionCost) : undefined,
        supplier_id: toIntId(body.supplierId),
        reference_no: nullable(body.poNo),
        funding_source: body.fundingSource ? toEnum(String(body.fundingSource)) : null,
        warranty_until: nullable(body.warrantyUntil),
        warehouse_location_id: toIntId(body.locationId),
        department: nullable(body.department),
        condition: body.condition ? toEnum(String(body.condition)) : undefined,
        // The status follows from documents; only the maintenance / disposal flag is set here.
        ...(has("flag") ? { flag: body.flag ? snake(String(body.flag)) : null } : {}),
        remarks: nullable(body.remarks),
      };
    },
    fields: {
      property_no: "propertyNo",
      type: "propertyType",
      property_classification_id: "classificationId",
      unit_of_measure_id: "unitOfMeasureId",
      serial_no: "serialNo",
      asset_tag: "assetTag",
      acquired_on: "acquisitionDate",
      acquisition_cost: "acquisitionCost",
      supplier_id: "supplierId",
      reference_no: "poNo",
      funding_source: "fundingSource",
      warranty_until: "warrantyUntil",
      warehouse_location_id: "locationId",
    },
    filters: {
      status: (value) => ({ status: snake(value) }),
      category: (value) => ({ category: toEnum(value) }),
      propertyType: (value) => ({ type: toEnum(value) }),
      condition: (value) => ({ condition: toEnum(value) }),
      classificationId: "property_classification_id",
      locationId: "warehouse_location_id",
      accountableId: "custodian_id",
      form: (value) => ({ form: value.toLowerCase() }),
    },
  },
};

/** Whether the SIMS backend has this registry. */
export const hasRegistry = (resource: string) => resource in REGISTRIES;

export const masters = {
  list(api: BaseQueryApi, resource: string, params?: ListParams): Promise<QueryResult<Paginated<MasterRecord>>> {
    const registry = REGISTRIES[resource];
    return getList<Row, MasterRecord>(api, registry.path, params, registry.toRecord, listQuery(params, registry.filters));
  },
  async get(api: BaseQueryApi, resource: string, id: string): Promise<QueryResult<MasterRecord>> {
    const registry = REGISTRIES[resource];
    const result = await getOne<Row>(api, `${registry.path}/${id}`);
    return result.error ? result : { data: registry.toRecord(result.data) };
  },
  async save(api: BaseQueryApi, resource: string, id: string | undefined, body: Body): Promise<QueryResult<MasterRecord>> {
    const registry = REGISTRIES[resource];
    const payload = Object.fromEntries(Object.entries(registry.toBody(body)).filter(([, value]) => value !== undefined));
    const result = await send<Row>(api, id ? "PATCH" : "POST", id ? `${registry.path}/${id}` : registry.path, payload, registry.fields);
    return result.error ? result : { data: registry.toRecord(result.data) };
  },
  remove: (api: BaseQueryApi, resource: string, id: string) => remove(api, `${REGISTRIES[resource].path}/${id}`),
};
