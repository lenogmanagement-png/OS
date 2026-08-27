import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  listExternalProjects,
  externalProjectValue,
} from "@/lib/hse-external-projects-api";

/**
 * The contracts an HSE record can be attached to: the parent contracts from
 * Contract Management, plus the External Project Register.
 *
 * Shared by Manpower Entry Monitoring and the PPE issuance register so the
 * two can never offer different lists — the value stored is the CTR number
 * for a contract and the project reference for a registered project, which is
 * that project's CTR number in every way that matters inside HSE.
 *
 * `GET /contracts` returns master rows only, which is what Contract
 * Management's front page lists. The levels below a master — the client
 * sections keyed in on the contract, and the SRFs — are deliberately not
 * offered: people are attached to the contract, not to one job under it.
 */
export type ContractOption = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
  client: string | null;
};

export type HseContractOption = {
  value: string;
  label: string;
  external: boolean;
};

async function fetchContractOptions(): Promise<ContractOption[]> {
  const res = await fetch("/api/contracts", { credentials: "include" });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const data = await res.json();
  // Every consumer iterates this. A server that answered with an error object
  // instead of a list would otherwise take the whole page down inside a
  // `for...of`, which is a worse failure than an empty picker.
  return Array.isArray(data) ? data : [];
}

export function useHseContractOptions(): HseContractOption[] {
  const { data: contracts } = useQuery({
    queryKey: ["hse-manpower-contract-options"],
    queryFn: fetchContractOptions,
  });
  const { data: projects } = useQuery({
    queryKey: ["hse-external-projects"],
    queryFn: listExternalProjects,
  });

  return useMemo(() => {
    // Deduped by stored value: it is the CTR string, so two contract rows
    // sharing one CTR are the same choice here.
    const seen = new Set<string>();
    const options: HseContractOption[] = [];
    // The description leads and the code follows in brackets: people pick the
    // contract by what the job is, and a list scanned by an opaque code is a
    // list nobody can choose from. The code is still shown, and still
    // searchable, because it is what gets stored. A contract with no
    // description falls back to its client, then to the code alone.
    for (const c of contracts ?? []) {
      const value = c.ctrNumber || `#${c.id}`;
      if (seen.has(value)) continue;
      seen.add(value);
      const name = c.description || c.client;
      options.push({
        value,
        label: name ? `${name} (${value})` : value,
        external: false,
      });
    }
    for (const p of projects ?? []) {
      const value = externalProjectValue(p);
      if (seen.has(value)) continue;
      seen.add(value);
      const name = p.name || p.client;
      // Marked, because "which contract is this?" has a different answer for
      // a registered project — it is HSE's own record, not Operation's.
      options.push({
        value,
        label: `${name ? `${name} (${value})` : value} · External project`,
        external: true,
      });
    }
    return options.sort((a, b) => a.label.localeCompare(b.label));
  }, [contracts, projects]);
}

/**
 * Resolves a stored value back to something readable — the description alone
 * for a table cell or a chart axis, the description with its code for a form.
 */
export function useHseContractLabels() {
  const options = useHseContractOptions();
  return useMemo(() => {
    const byValue = new Map<string, string>();
    for (const o of options) {
      const name = o.label
        .replace(/ · External project$/, "")
        .replace(/ \([^()]*\)$/, "");
      if (name && name !== o.value) byValue.set(o.value, name);
    }
    return {
      label: (stored: string | null | undefined) =>
        stored ? (byValue.get(stored) ?? stored) : "",
      full: (stored: string | null | undefined) => {
        if (!stored) return "";
        const d = byValue.get(stored);
        return d ? `${d} (${stored})` : stored;
      },
    };
  }, [options]);
}
