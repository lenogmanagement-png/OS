export type QuotationMode = "sor" | "free_text";
export type QuotationStatus = "draft" | "final";

export interface InitialQuotation {
  id: number;
  referenceContractId: number | null;
  mode: QuotationMode;
  quotationNo: string | null;
  quotationDate: string | null;
  clientName: string | null;
  clientAddress: string | null;
  attentionTo: string | null;
  subject: string | null;
  yourRef: string | null;
  fromRef: string | null;
  srfNo: string | null;
  status: QuotationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface InitialQuotationLineItem {
  id: number;
  initialQuotationId: number;
  description: string;
  referenceCode: string | null;
  qty: string;
  uom: string | null;
  unitPrice: string;
  sourceSorId: number | null;
  sourceRateVariant: string | null;
  sortOrder: number;
}

export interface SorOption {
  sorId: number;
  position: string;
  variants: { label: string; rate: number; uom: string; code: string | null }[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as T;
}

export const listInitialQuotations = () =>
  request<InitialQuotation[]>("/api/initial-quotations");

export const getInitialQuotation = (id: number) =>
  request<InitialQuotation & { lineItems: InitialQuotationLineItem[] }>(
    `/api/initial-quotations/${id}`,
  );

export const createInitialQuotation = (input: Partial<InitialQuotation>) =>
  request<InitialQuotation>("/api/initial-quotations", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const updateInitialQuotation = (
  id: number,
  input: Partial<InitialQuotation>,
) =>
  request<InitialQuotation>(`/api/initial-quotations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });

export const deleteInitialQuotation = (id: number) =>
  request<void>(`/api/initial-quotations/${id}`, { method: "DELETE" });

export const addLineItem = (
  quotationId: number,
  input: Partial<InitialQuotationLineItem>,
) =>
  request<InitialQuotationLineItem>(
    `/api/initial-quotations/${quotationId}/line-items`,
    { method: "POST", body: JSON.stringify(input) },
  );

export const updateLineItem = (
  lineId: number,
  input: Partial<InitialQuotationLineItem>,
) =>
  request<InitialQuotationLineItem>(
    `/api/initial-quotations/line-items/${lineId}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );

export const deleteLineItem = (lineId: number) =>
  request<void>(`/api/initial-quotations/line-items/${lineId}`, {
    method: "DELETE",
  });

export const getSorOptions = (contractId: number) =>
  request<SorOption[]>(`/api/initial-quotations/sor-options/${contractId}`);
