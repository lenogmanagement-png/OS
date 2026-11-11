import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// Reuse the existing build dependency; never load the API server or database.
const require = createRequire(
  new URL("../../../api-server/package.json", import.meta.url),
);
const { build } = require("esbuild");
const app = fileURLToPath(new URL("../../", import.meta.url));
let directory;
let render;

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "lenog-contractor-template-"));
  const outfile = path.join(directory, "render.mjs");
  await build({
    stdin: {
      contents: `import React from "react";
        import { renderToStaticMarkup } from "react-dom/server";
        import { OfferLetterDocument } from "./src/components/offer-letter-document";
        export const render = (letter) => renderToStaticMarkup(<OfferLetterDocument letter={letter} />);`,
      resolveDir: app,
      loader: "tsx",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    jsx: "automatic",
    outfile,
    alias: { "@": path.join(app, "src") },
    loader: { ".jpg": "dataurl", ".png": "dataurl" },
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
    },
  });
  ({ render } = await import(pathToFileURL(outfile).href));
});

after(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

const letter = {
  id: 999999,
  letterType: "independent_contractor",
  refSeries: "FRE",
  refYear: 2026,
  runningNumber: 987,
  letterDate: "2026-11-11",
  employeeName: "Fixture Contractor",
  nric: "TEST-NRIC",
  address: "Fixture Address",
  position: "Technician",
  monthlySalary: "2500",
  employmentStartDate: "2026-01-01",
  employmentEndDate: "2026-12-31",
  placeOfWork: "Fixture Site",
  reportingTo: "Fixture Client",
  effectiveDate: "2026-01-01",
  servicesProvided: "Fixture Services",
  ratePeriod: "maintenance",
  hourlyRate: "20",
  contractId: null,
  createdAt: "",
  updatedAt: "",
};

test("contractor metadata stays blank between the letterhead and title", () => {
  const html = render(letter);
  const paragraphs = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)];
  assert.equal(paragraphs[0][1].replace(/<[^>]*>/g, ""), "Our Ref :");
  assert.equal(paragraphs[1][1].replace(/<[^>]*>/g, ""), "Date :");
  assert.equal(paragraphs[2][1], "INDEPENDENT CONTRACTOR CONTRACT");
  assert.ok(html.indexOf('alt="Lenog"') < paragraphs[0].index);
  assert.equal((html.match(/class="offer-letter-sheet"/g) ?? []).length, 10);
  assert.ok(html.includes("Doc No: LENOG-HR-DOC-4"));
  assert.match(paragraphs[0][1], /width:36pt/);
  assert.match(paragraphs[1][1], /width:36pt/);
  assert.ok(html.includes("Liberation Serif"));
  assert.ok(html.includes("border-top:5px double"));
});

test("stored reference and letter date never populate either contractor rate period", () => {
  for (const ratePeriod of ["maintenance", "shutdown"]) {
    const original = render({ ...letter, ratePeriod });
    const changed = render({
      ...letter,
      ratePeriod,
      refSeries: "TEST-REF",
      refYear: 2099,
      runningNumber: 123456,
      letterDate: "2099-12-25",
    });
    assert.equal(changed, original);
  }
});

for (const letterType of ["fixed_sor", "support_service_sor"]) {
  test(`${letterType} continues to populate its own reference and date`, () => {
    const html = render({ ...letter, letterType, refSeries: "ECS" });
    const paragraphs = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)];
    assert.match(
      paragraphs.find((p) => p[1].startsWith("Our Ref"))?.[1] ?? "",
      /Our Ref : LENOG\/HR-OL-ECS\/2026-987/,
    );
    assert.match(
      paragraphs.find((p) => p[1].startsWith("Date"))?.[1] ?? "",
      /11<sup>th<\/sup> November 2026/,
    );
    assert.ok(html.includes("Doc No: LENOG-HR-DOC-3"));
  });
}
