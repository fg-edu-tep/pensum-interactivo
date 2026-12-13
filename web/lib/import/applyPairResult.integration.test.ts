// applyPairResult against a real database: an API sync must take over the
// official load's ("archivo") offering rows, and a failed sync must not wipe them.
//
// Runs ONLY against a scratch database (DATABASE_URL must name a database
// containing "test"). Uses a term no real data has and cleans up after itself.
//   DATABASE_URL=postgresql://pensum:pensum@localhost:5433/pensum_test \
//     node --import tsx --test lib/import/applyPairResult.integration.test.ts
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import type { CoursePairResult, OfferingAggregate } from "../pairing/pairCatalog";

const url = process.env.DATABASE_URL ?? "";
const skip = !/\/[^/?]*test[^/?]*(\?|$)/i.test(url) && "DATABASE_URL is not a scratch (…test…) database";
const TERM = "209910"; // no real catalog uses it

type Db = typeof import("../db");
let prisma: Db["prisma"];
let applyPairResult: typeof import("./persistCatalog").applyPairResult;
let cc: { id: number; courseId: number | null; displayCode: string; name: string; credits: number; suggestedSemester: number; prereqText: string | null; pairingStatus: string | null; sortIndex: number };
let hadManual = false;

before(async () => {
  if (skip) return;
  prisma = (await import("../db")).prisma;
  applyPairResult = (await import("./persistCatalog")).applyPairResult;
  const row = await prisma.catalogCourse.findFirst({ where: { isPlaceholder: false, courseId: { not: null } }, orderBy: { id: "asc" } });
  assert.ok(row, "the scratch database needs a seeded plan");
  cc = row as typeof cc;
  hadManual = !!(await prisma.manualPairing.findUnique({ where: { catalogCourseId: cc.id } }));
});

after(async () => {
  if (skip) return;
  await prisma.courseOffering.deleteMany({ where: { courseId: cc.courseId!, term: TERM } });
  await prisma.catalogCourse.update({ where: { id: cc.id }, data: { pairingStatus: cc.pairingStatus as never } });
  if (!hadManual) await prisma.manualPairing.deleteMany({ where: { catalogCourseId: cc.id } });
  await prisma.$disconnect();
});

const offering = (p: Partial<OfferingAggregate> = {}): OfferingAggregate => ({
  normalizedCode: "X", term: TERM, offered: true, canonicalTitle: "API TITLE", canonicalCredits: 3, sectionCount: 2,
  seatsAvailableMin: 1, seatsAvailableMax: 5, attrs: [], ptrmSet: ["16"], syncError: null, ...p,
});
const failed = (): CoursePairResult => ({
  sortIndex: cc.sortIndex, normalizedCode: "X", pairingStatus: "sync_failed",
  offering: offering({ offered: false, sectionCount: 0, canonicalTitle: null, syncError: "HTTP 403" }),
});
const archivoRow = () =>
  prisma.courseOffering.create({
    data: { courseId: cc.courseId!, term: TERM, offered: true, canonicalTitle: "FILE TITLE", canonicalCredits: 3, sectionCount: 0, source: "archivo" },
  });
const row = () => prisma.courseOffering.findUniqueOrThrow({ where: { courseId_term: { courseId: cc.courseId!, term: TERM } } });
const clear = () => prisma.courseOffering.deleteMany({ where: { courseId: cc.courseId!, term: TERM } });

test("a failed sync keeps the official load's verdict and only records the error", { skip }, async () => {
  await clear();
  await archivoRow();
  await applyPairResult(failed(), cc, TERM, new Map());
  const o = await row();
  assert.deepEqual([o.source, o.offered, o.canonicalTitle, o.syncError], ["archivo", true, "FILE TITLE", "HTTP 403"]);
});

test("a good sync takes the row over: source api + requirements", { skip }, async () => {
  await clear();
  await archivoRow();
  await applyPairResult(
    {
      sortIndex: cc.sortIndex, normalizedCode: "X", pairingStatus: "auto_paired", offering: offering(),
      details: {
        nrc: "86488", prereqText: "IELE 3018* Y IIND 2401", prereqTree: { op: "AND", items: [{ op: "COURSE", code: "IELE3018", soft: true }, { op: "COURSE", code: "IIND2401", soft: false }] },
        coreq: [], coreqTree: null, restrictions: [], compl: [], master: [], syncError: null,
        variants: [
          { sections: ["1", "2"], nrcs: ["1", "2"], prereqText: "IELE 3018* Y IIND 2401", prereqTree: null, coreqCodes: [] },
          { sections: ["A"], nrcs: ["3"], prereqText: "IELE 3018*", prereqTree: null, coreqCodes: [] },
        ],
      },
    },
    cc, TERM, new Map()
  );
  const o = await row();
  assert.deepEqual([o.source, o.offered, o.sectionCount, o.apiPrereqText, o.detailsError], ["api", true, 2, "IELE 3018* Y IIND 2401", null]);
  assert.ok(o.detailsSyncedAt);
  assert.deepEqual((o.detailsVariants as { sections: string[] }[]).map((v) => v.sections), [["1", "2"], ["A"]]);

  // …and a later failure doesn't undo it
  await applyPairResult(failed(), cc, TERM, new Map());
  const after = await row();
  assert.deepEqual([after.source, after.offered, after.apiPrereqText, after.syncError], ["api", true, "IELE 3018* Y IIND 2401", "HTTP 403"]);
});

test("a failed sync with no row yet still records it (as before)", { skip }, async () => {
  await clear();
  await applyPairResult(failed(), cc, TERM, new Map());
  const o = await row();
  assert.deepEqual([o.source, o.offered, o.syncError], ["api", false, "HTTP 403"]);
});
