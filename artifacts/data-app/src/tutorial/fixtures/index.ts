import type { Routes, SandboxContext } from "../sandbox-kit";
import { registerContractManagement } from "./contract-management";
import { registerFacility } from "./facility";
import { registerHr } from "./hr";
import { registerOebt } from "./oebt";
import { registerSystem } from "./system";

/** Registers every module's dummy endpoints for one lesson run. */
export function registerModuleFixtures(r: Routes, ctx: SandboxContext): void {
  registerContractManagement(r);
  registerFacility(r, ctx);
  registerHr(r, ctx);
  registerOebt(r, ctx);
  registerSystem(r, ctx);
}
