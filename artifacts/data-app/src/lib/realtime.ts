import { useEffect, useRef } from "react";
import { io, type Socket } from "socket.io-client";
import { isTutorialActive } from "@/tutorial/mode";

let socket: Socket | null = null;

/** Drop subscriptions and locks when the account or permissions change. */
export function resetRealtime(): void {
  socket?.disconnect();
  socket = null;
}

// One shared connection for the whole app — every page that needs live
// updates joins/leaves its own "room" on this same socket rather than each
// opening a separate connection.
// During a tutorial lesson the records are dummy ones that exist only in the
// browser, so no lock is taken or asked about on the real server: every
// claim succeeds, nobody else holds anything, and no events arrive.
const tutorialSocket = {
  emit(event: string, ...args: unknown[]) {
    const done = args[args.length - 1];
    if (typeof done !== "function") return;
    if (event === "claim-record") done({ ok: true, holder: null });
    else if (event === "record-locks") done([]);
  },
  on() {},
  off() {},
  disconnect() {},
} as unknown as Socket;

function getSocket(): Socket {
  if (isTutorialActive()) return tutorialSocket;
  if (!socket) {
    socket = io({ withCredentials: true, path: "/socket.io" });
  }
  return socket;
}

export type RealtimeUser = { id: number; firstName: string; lastName: string };
export type LockStatus = { locked: boolean; holder: RealtimeUser | null; isMine: boolean };

// Subscribes to live updates for a single contract/SRF record. Fires
// `onUpdate` whenever another client saves a change to this exact record
// (id match is checked here so a shared socket handling multiple rooms at
// once doesn't cross-fire), `onChildrenChanged` whenever an SRF is created
// or deleted under this contract (list-level change, no single row to hand
// back — the caller should refetch the list), and `onLockChange` for the
// whole-record editing lock — whoever opens the record first holds it
// until they leave; everyone else is told who's holding it.
export function useContractRealtime(
  contractId: number | null | undefined,
  handlers: {
    onUpdate?: (row: Record<string, unknown>, updatedBy: RealtimeUser | null) => void;
    onChildrenChanged?: (updatedBy: RealtimeUser | null) => void;
    onLockChange?: (status: LockStatus) => void;
  },
) {
  // Keep the latest handlers in a ref so the effect below doesn't need to
  // re-subscribe every time the caller passes a new inline function.
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!contractId) return;
    const s = getSocket();
    s.emit("join-contract", contractId);

    function onUpdated(payload: { contractId: number; row: Record<string, unknown>; updatedBy: RealtimeUser | null }) {
      if (payload.contractId === contractId) handlersRef.current.onUpdate?.(payload.row, payload.updatedBy);
    }
    function onChildrenChanged(payload: { parentContractId: number; updatedBy: RealtimeUser | null }) {
      if (payload.parentContractId === contractId) handlersRef.current.onChildrenChanged?.(payload.updatedBy);
    }
    function onLockStatus(payload: { contractId: number; locked: boolean; holder: RealtimeUser | null; isMine: boolean }) {
      if (payload.contractId === contractId) handlersRef.current.onLockChange?.({ locked: payload.locked, holder: payload.holder, isMine: payload.isMine });
    }
    function onLockChanged(payload: { contractId: number; locked: boolean; holder: RealtimeUser | null }) {
      if (payload.contractId === contractId) handlersRef.current.onLockChange?.({ locked: payload.locked, holder: payload.holder, isMine: false });
    }

    s.on("contract:updated", onUpdated);
    s.on("contract:children-changed", onChildrenChanged);
    s.on("contract:lock-status", onLockStatus);
    s.on("contract:lock-changed", onLockChanged);

    return () => {
      s.emit("leave-contract", contractId);
      s.off("contract:updated", onUpdated);
      s.off("contract:children-changed", onChildrenChanged);
      s.off("contract:lock-status", onLockStatus);
      s.off("contract:lock-changed", onLockChanged);
    };
  }, [contractId]);
}

export type ClaimResult = { ok: boolean; holder: RealtimeUser | null };

// How long to wait for the server to answer a claim before letting the
// edit through anyway. Realtime being down shouldn't make the SRF list
// read-only — and it isn't the enforcement point in any case: the PATCH
// route checks the lock too and answers 423, so the worst case degrades
// to the behaviour there was before locks existed.
const CLAIM_TIMEOUT_MS = 4000;

/**
 * Takes the whole-record editing lock on one contract/SRF — the same lock
 * the form takes by opening a record, so the two can't both be held.
 * Resolves `{ ok: false, holder }` when someone else already has it.
 */
export function claimRecord(contractId: number): Promise<ClaimResult> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (res: ClaimResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };
    const timer = setTimeout(() => done({ ok: true, holder: null }), CLAIM_TIMEOUT_MS);
    getSocket().emit("claim-record", contractId, done);
  });
}

/**
 * Which of these records is somebody already editing, right now. Lock
 * broadcasts only carry transitions, so a list has to ask once on open or
 * it shows a record that's already in use as free.
 */
export function fetchRecordLocks(
  contractIds: number[],
): Promise<{ contractId: number; holder: RealtimeUser }[]> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (res: { contractId: number; holder: RealtimeUser }[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(Array.isArray(res) ? res : []);
    };
    const timer = setTimeout(() => done([]), CLAIM_TIMEOUT_MS);
    getSocket().emit("record-locks", contractIds, done);
  });
}

/** Gives the lock back. Safe to call for a record this client never held. */
export function releaseRecord(contractId: number): void {
  getSocket().emit("release-record", contractId);
}

// Watches lock changes for every SRF under a parent contract at once —
// used by the SRF list table to show an "in use" indicator per row.
// Requires the parent's own room to already be joined (contract-workspace's
// useContractRealtime call on the parent id does this), so this just adds
// a listener rather than joining anything itself.
export function useChildLockWatcher(onLockChange: (contractId: number, status: LockStatus) => void) {
  const handlerRef = useRef(onLockChange);
  handlerRef.current = onLockChange;

  useEffect(() => {
    const s = getSocket();
    function onLockChanged(payload: { contractId: number; locked: boolean; holder: RealtimeUser | null }) {
      handlerRef.current(payload.contractId, { locked: payload.locked, holder: payload.holder, isMine: false });
    }
    s.on("contract:lock-changed", onLockChanged);
    return () => { s.off("contract:lock-changed", onLockChanged); };
  }, []);
}
