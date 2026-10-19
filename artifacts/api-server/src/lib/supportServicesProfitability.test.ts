import { statutoryFor } from "./statutoryTables";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  emptySupportCostCategories,
  supportServicesProfitability,
} from "@workspace/db/support-services-cost-plans";

const source = readFileSync(
  "artifacts/api-server/src/lib/supportServicesProfitability.ts",
  "utf8",
);
const ast = ts.createSourceFile(
  "supportServicesProfitability.ts",
  source,
  ts.ScriptTarget.Latest,
  true,
);
const code = ts.transpileModule(
  ast.statements
    .filter(
      (node) =>
        !ts.isImportDeclaration(node) && !ts.isTypeAliasDeclaration(node),
    )
    .map((node) => node.getText(ast).replace(/^export /, ""))
    .join("\n") + "\nloadSupportServicesProfitability",
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const person = (id: number, name = `Worker ${id}`) => ({
  manpowerId: id,
  name,
  position: "Technician",
});
function plan() {
  const categories = emptySupportCostCategories();
  categories.operation = {
    checked: true,
    price: "100.00",
    manpower: [person(1), person(2)],
  };
  categories.ppe = { checked: true, price: "50.00", manpower: [person(1)] };
  categories.male = {
    checked: false,
    price: "999.00",
    manpower: [person(1), person(2)],
  };
  return categories;
}

test("profit equals management fee and margin includes checked costs per assigned SRF manpower", () => {
  const result = supportServicesProfitability(
    plan(),
    [1, 2, 2, 99],
    1000,
    "claim",
  );
  assert.deepEqual(result, {
    managementFee: 1000,
    assignedCost: 250,
    basicSalary: 0,
    statutoryContribution: 0,
    overtimeCost: 0,
    totalCost: 250,
    profit: 1000,
    margin: 0.8,
    feeSource: "claim",
  });
  assert.equal(
    supportServicesProfitability(plan(), [2], 1000, "claim").totalCost,
    100,
  );
  assert.equal(
    supportServicesProfitability(plan(), [], 1000, "claim").totalCost,
    0,
  );
});
test("zero fees and zero total cost plus profit are handled without division by zero", () => {
  assert.deepEqual(supportServicesProfitability(plan(), [1], 0, "invoice"), {
    managementFee: 0,
    assignedCost: 150,
    basicSalary: 0,
    statutoryContribution: 0,
    overtimeCost: 0,
    totalCost: 150,
    profit: 0,
    margin: 0,
    feeSource: "invoice",
  });
  assert.equal(
    supportServicesProfitability(plan(), [1], 100, "claim").margin,
    0.4,
  );
  assert.equal(
    supportServicesProfitability(undefined, [1], 100, "quotation").margin,
    1,
  );
  const categories = plan();
  categories.ppe.price = "0.10";
  categories.operation.price = "0.20";
  assert.equal(
    supportServicesProfitability(categories, [1, 2], 1, "claim").totalCost,
    0.5,
  );
});

function fixture() {
  const table = (name: string) => ({
    name,
    id: "id",
    contractId: "contractId",
  });
  const contractsTable = table("contracts"),
    manpowerTable = table("manpower"),
    manpowerProposalsTable = table("proposals"),
    supportServicesClaimLinesTable = table("claims"),
    supportServicesCostPlansTable = table("plans"),
    supportServicesPayrollLinesTable = table("payroll"),
    employeesTable = table("employees");
  const data: Record<string, any[]> = {
    contracts: [
      { id: 42, sorType: "Support Services SoR" },
      { id: 43, sorType: "Fixed SoR" },
    ],
    manpower: [
      { id: 1, contractId: 42, name: "Worker 1" },
      { id: 2, contractId: 42, name: "Worker 2" },
    ],
    plans: [{ contractId: 42, categories: plan() }],
    payroll: [],
    claims: [
      {
        contractId: 44,
        workerName: "Worker 1",
        rateType: "Monthly Management Fee",
        unitPrice: "1000",
        unitQty: "1",
      },
      {
        contractId: 44,
        workerName: "Worker 1",
        rateType: "Basic Salary",
        unitPrice: "8000",
        unitQty: "1",
      },
    ],
    proposals: [
      {
        contractId: 44,
        category: "quotation",
        workerName: "Worker 1",
        rateType: "Monthly Management Fee",
        totalAmount: "1200",
      },
    ],
  };
  const db = {
    select: () => ({
      from: (table: { name: string }) => {
        const query = {
          leftJoin: () => query,
          where: async (filter: (row: any) => boolean) =>
            data[table.name].filter(filter),
        };
        return query;
      },
    }),
  };
  const load = runInNewContext(code, {
    db,
    contractsTable,
    manpowerTable,
    manpowerProposalsTable,
    supportServicesClaimLinesTable,
    supportServicesCostPlansTable,
    supportServicesPayrollLinesTable,
    employeesTable,
    ageFrom: () => null,
    ageFromNric: () => null,
    statutoryFor,
    eq: () => ({}),
    supportServicesProfitability,
    inArray: (key: string, values: any[]) => (row: any) =>
      values.includes(row[key]),
  }) as (rows: any[]) => Promise<Map<number, any>>;
  return {
    data,
    load,
    srf: {
      id: 44,
      parentContractId: 42,
      sorType: "Fixed SoR",
      monthlyManpowerIds: [1, 2],
      cost: "99999",
      miscCost: "0.5",
      invoiceAmount: "10000",
    },
  };
}
test("SRFs inherit parent SOR and ignore payroll, miscellaneous uplift and full invoice in management margin", async () => {
  const { load, srf } = fixture();
  const f = (await load([srf])).get(44)!;
  assert.equal(f.managementFee, 1000);
  assert.equal(f.totalCost, 8250);
  assert.equal(f.assignedCost, 250);
  assert.equal(f.profit, 1000);
  assert.equal(f.margin, Number((1000 / (f.totalCost + 1000)).toFixed(6)));
  assert.equal((await load([{ ...srf, parentContractId: 43 }])).size, 0);
  assert.equal((await load([{ ...srf, parentContractId: null }])).size, 0);
});
test("invoice management lines take precedence, including an explicitly zero fee", async () => {
  const { data, load, srf } = fixture();
  data.proposals.push({
    contractId: 44,
    category: "invoice",
    rateType: "Monthly Management Fee",
    totalAmount: "500",
  });
  assert.equal((await load([srf])).get(44)?.margin, 0.666667);
  data.proposals.at(-1)!.totalAmount = "0";
  const f = (await load([srf])).get(44)!;
  assert.equal(f.managementFee, 0);
  assert.equal(f.margin, 0);
  assert.equal(f.feeSource, "invoice");
});
test("before a claim exists management fees come from quotation, and saved plan changes recalculate immediately", async () => {
  const { data, load, srf } = fixture();
  data.claims = [];
  assert.equal((await load([srf])).get(44)?.managementFee, 1200);
  data.plans[0].categories.operation.price = "200";
  assert.equal((await load([srf])).get(44)?.assignedCost, 450);
  data.plans[0].categories.operation.checked = false;
  assert.equal((await load([srf])).get(44)?.assignedCost, 50);
});
test("legacy names resolve only within the same contract and never guess between identical names", async () => {
  const { data, load, srf } = fixture();
  srf.monthlyManpowerIds = [];
  assert.equal((await load([srf])).get(44)?.assignedCost, 150);
  data.manpower.push({ id: 9, contractId: 999, name: "Worker 1" });
  assert.equal((await load([srf])).get(44)?.assignedCost, 150);
  data.manpower.push({ id: 3, contractId: 42, name: "Worker 1" });
  assert.equal((await load([srf])).get(44)?.assignedCost, 0);
});
test("explicit IDs survive roster name changes and line duplicates do not multiply costs", async () => {
  const { data, load, srf } = fixture();
  data.manpower[0].name = "Renamed Worker";
  data.claims.push({ ...data.claims[0], rateType: "Normal OT Hours" });
  assert.equal((await load([srf])).get(44)?.assignedCost, 250);
});

test("contract API responses expose the same calculated cost, profit and margin while preserving invoice/payroll inputs", async () => {
  const { load, srf } = fixture();
  const contractSource = readFileSync(
    "artifacts/api-server/src/routes/contracts.ts",
    "utf8",
  );
  const contractAst = ts.createSourceFile(
    "contracts.ts",
    contractSource,
    ts.ScriptTarget.Latest,
    true,
  );
  const functions = [
    "toNum",
    "toNumOrNull",
    "baseFields",
    "computeRows",
    "computeFields",
  ];
  const contractCode = ts.transpileModule(
    contractAst.statements
      .filter(
        (node) =>
          ts.isFunctionDeclaration(node) &&
          functions.includes(node.name?.text ?? ""),
      )
      .map((node) => node.getText(contractAst))
      .join("\n") + "\ncomputeFields",
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const compute = runInNewContext(contractCode, {
    loadSupportServicesProfitability: load,
  }) as Function;
  const actual = await compute(srf);
  assert.equal(actual.totalCost, 8250);
  assert.equal(actual.profit, 1000);
  assert.equal(actual.margin, 0.108108);
  assert.equal(actual.invoiceAmount, 10000);
  assert.equal(actual.cost, 99999);
  assert.equal(actual.supportServicesFinancials.managementFee, 1000);
  const otherSor = await compute({ ...srf, parentContractId: 43 });
  assert.equal(otherSor.totalCost, 149998.5);
  assert.equal(otherSor.profit, -139998.5);
  assert.equal(otherSor.supportServicesFinancials, null);
});
test("dashboard profit uses the shared result without changing invoice revenue", async () => {
  const { load, srf } = fixture();
  const dashboardSource = readFileSync(
    "artifacts/api-server/src/routes/dashboard.ts",
    "utf8",
  );
  const dashboardAst = ts.createSourceFile(
    "dashboard.ts",
    dashboardSource,
    ts.ScriptTarget.Latest,
    true,
  );
  const functions = ["toNum", "computeProfit"];
  const dashboardCode = ts.transpileModule(
    dashboardAst.statements
      .filter(
        (node) =>
          ts.isFunctionDeclaration(node) &&
          functions.includes(node.name?.text ?? ""),
      )
      .map((node) => node.getText(dashboardAst))
      .join("\n") + "\ncomputeProfit",
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const compute = runInNewContext(dashboardCode) as Function;
  const actual = compute({
    ...srf,
    supportServicesFinancials: (await load([srf])).get(44),
  });
  assert.equal(actual.invoiceAmount, 10000);
  assert.equal(actual.profitRevenue, 9250);
  assert.equal(actual.totalCost, 8250);
  assert.equal(actual.profit, 1000);
  assert.equal(actual.margin, 0.108108);
});

test("total cost includes salary, statutory contribution and both OT types without reducing management profit twice", () => {
  const f = supportServicesProfitability(plan(), [1, 2], 1000, "claim", {
    basicSalary: 8000,
    statutoryContribution: 260,
    overtimeCost: 700,
  });
  assert.equal(f.assignedCost, 250);
  assert.equal(f.totalCost, 9210);
  assert.equal(f.profit, 1000);
  assert.equal(f.margin, Number((1000 / (f.totalCost + 1000)).toFixed(6)));
});

test("claim total cost uses calculated statutory contributions and all OT, ignoring stale stored statutory quantities", async () => {
  const { data, load, srf } = fixture();
  data.claims.push(
    {
      contractId: 44,
      workerName: "Worker 1",
      rateType: "Statutory Contribution",
      unitPrice: "1",
      unitQty: "99999",
    },
    {
      contractId: 44,
      workerName: "Worker 1",
      rateType: "Normal OT Hours",
      unitPrice: "1",
      unitQty: "300",
    },
    {
      contractId: 44,
      workerName: "Worker 1",
      rateType: "Sun/PH OT Hours",
      unitPrice: "1",
      unitQty: "400",
    },
    {
      contractId: 44,
      workerName: "Worker 1",
      rateType: "Monthly Training Allocation",
      unitPrice: "999",
      unitQty: "1",
    },
  );
  const f = (await load([srf])).get(44)!;
  assert.equal(f.basicSalary, 8000);
  assert.equal(f.overtimeCost, 700);
  assert.equal(f.statutoryContribution, statutoryFor(8000, 700, null).total);
  assert.equal(
    f.totalCost,
    Math.round((8000 + 700 + f.statutoryContribution + 250) * 100) / 100,
  );
  assert.equal(f.profit, 1000);
  assert.equal(f.margin, Number((1000 / (f.totalCost + 1000)).toFixed(6)));
  data.payroll.push({
    contractId: 44,
    workerName: "Worker 1",
    statutoryLocked: true,
    emplyrEpf: "200",
    emplyrSocso: "50",
    emplyrEis: "10",
  });
  const frozen = (await load([srf])).get(44)!;
  assert.equal(frozen.statutoryContribution, 260);
  assert.equal(frozen.totalCost, 9210);
  assert.equal(frozen.profit, 1000);
});

test("invoice total cost includes only basic, statutory, all OT and assigned costs; fee and training are excluded", async () => {
  const { data, load, srf } = fixture();
  for (const [rateType, amount] of [
    ["Monthly Management Fee", 500],
    ["Basic Salary", 2000],
    ["Statutory Contribution", 300],
    ["Normal OT Hours", 100],
    ["Sun/PH OT Hours", 200],
    ["Monthly Training Allocation", 999],
  ]) {
    data.proposals.push({
      contractId: 44,
      category: "invoice",
      rateType,
      totalAmount: String(amount),
    });
  }
  const f = (await load([srf])).get(44)!;
  assert.equal(f.totalCost, 2850);
  assert.equal(f.assignedCost, 250);
  assert.equal(f.profit, 500);
  assert.equal(f.margin, 0.149254);
});

test("margin is blank only when total cost plus total profit is zero", () => {
  const empty = supportServicesProfitability(undefined, [], 0, "quotation");
  assert.equal(empty.totalCost, 0);
  assert.equal(empty.profit, 0);
  assert.equal(empty.margin, null);
  const costOnly = supportServicesProfitability(plan(), [1], 0, "claim");
  assert.equal(costOnly.profit, 0);
  assert.equal(costOnly.margin, 0);
});

test("increasing assigned cost changes margin without reducing total profit", () => {
  const categories = plan();
  const labour = {
    basicSalary: 8000,
    statutoryContribution: 260,
    overtimeCost: 700,
  };
  const before = supportServicesProfitability(
    categories,
    [1, 2],
    1000,
    "claim",
    labour,
  );
  categories.operation.price = "200.00";
  const after = supportServicesProfitability(
    categories,
    [1, 2],
    1000,
    "claim",
    labour,
  );
  assert.equal(after.totalCost, 9410);
  assert.equal(before.profit, 1000);
  assert.equal(after.profit, 1000);
  assert.equal(after.margin, 0.096061);
  assert.ok(after.margin! < before.margin!);
});
