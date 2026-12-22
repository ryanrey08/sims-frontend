/**
 * The backend's enum values are snake_case (`cold_storage`, `net_30`, `furniture_and_fixtures`);
 * the screens show labels ("Cold Storage", "Net 30", "Furniture & Fixtures").
 */

/** A label to the backend's value: "Furniture & Fixtures" → "furniture_and_fixtures". */
export function toEnum(label: string): string {
  return label
    .trim()
    .replace(/&/g, " and ")
    .replace(/\s*\/\s*/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** The backend's value to the matching label among `labels`, or a readable fallback. */
export function fromEnum(value: string | null | undefined, labels: readonly string[]): string {
  if (!value) return "";
  return labels.find((label) => toEnum(label) === value) ?? value.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

/** snake_case status → the app's kebab-case status ("for_maintenance" → "for-maintenance"). */
export const kebab = (value: string | null | undefined) => (value ?? "").replace(/_/g, "-");
/** The app's kebab-case value → snake_case. */
export const snake = (value: string | null | undefined) => (value ?? "").replace(/-/g, "_");
