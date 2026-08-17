export type IncidentSeverity = "low" | "medium" | "high";
export type IncidentStatus = "open" | "closed";

export const INCIDENT_TYPES = [
  "first_aid_case",
  "medical_treatment_case",
  "lost_time_injury",
  "fatality",
  "fire_explosion",
  "loss_of_containment",
  "spill",
  "asset_damage",
  "zero_rules_violation",
  "regulatory_non_compliance",
  "occupational_disease",
  "security_infringement",
  "near_miss",
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  first_aid_case: "First Aid Case",
  medical_treatment_case: "Medical Treatment Case",
  lost_time_injury: "Lost Time Injury",
  fatality: "Fatality",
  fire_explosion: "Fire / Explosion",
  loss_of_containment: "Loss of Containment",
  spill: "Spill (Major/Minor)",
  asset_damage: "Asset Damage",
  zero_rules_violation: "Zero Rules Violation",
  regulatory_non_compliance: "HSE Regulatory Non-Compliance",
  occupational_disease: "Occupational Disease",
  security_infringement: "Safety / Security Infringement",
  near_miss: "Near Miss",
};

export interface IncidentRegister {
  id: number;
  referenceNo: string | null;
  incidentDate: string;
  incidentType: IncidentType;
  location: string;
  severity: IncidentSeverity;
  description: string;
  investigator: string | null;
  correctiveAction: string | null;

  projectName: string | null;
  incidentTime: string | null;
  immediateAction: string | null;
  preventiveAction: string | null;
  personnelInvolved: string | null;
  activityPerformed: string | null;
  /** "if yes, please state" — blank means none involved. */
  propertyInvolved: string | null;
  /** "if yes, please state where" — blank means no injuries. */
  injuries: string | null;

  status: IncidentStatus;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type InsertIncidentRegister = Omit<
  IncidentRegister,
  "id" | "status" | "closedAt" | "createdAt" | "updatedAt"
>;

class IncidentRegisterApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new IncidentRegisterApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

export function listIncidents() {
  return request<IncidentRegister[]>("/api/hse/incidents");
}

export function createIncident(input: InsertIncidentRegister) {
  return request<IncidentRegister>("/api/hse/incidents", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateIncident(
  id: number,
  input: Partial<InsertIncidentRegister> & { status?: IncidentStatus },
) {
  return request<IncidentRegister>(`/api/hse/incidents/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export { IncidentRegisterApiError };
