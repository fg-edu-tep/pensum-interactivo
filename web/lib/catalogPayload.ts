// Builds the denormalized document the student panel consumes for one catalog.
// The `courses` array uses the exact `Course` shape from app/src/lib/types.ts so
// availability.ts and the React Flow graph work unchanged; edges are derived here
// from the stored prereq/coreq trees.

import { prisma } from "./db";
import { termLabel, termFromDate, planTerm } from "./term";
import { planningTermSetting } from "./import/official/settings";
import { ENGLISH_REQ_CODE_RE, LEGACY_ENGLISH_REQ_CODE_SOURCE } from "./types";
import { parseRequirement } from "./import/requirementParser";
import { sortCatalogs } from "./catalogOrder";
import { withRuleDefaults } from "./creditUnlocks";
import { isCourseCategory } from "./courseCategory";
import type {
  CatalogPayload,
  CatalogRules,
  Course,
  ElectiveDTO,
  OfferingBadge,
  ReqNode,
  RequirementNodeDTO,
  RequirementSource,
  Restriction,
} from "./types";

function safeRe(src: string | null | undefined): RegExp | null {
  if (!src) return null;
  try {
    return new RegExp(src);
  } catch {
    return null;
  }
}
import { collectCourseCodes } from "./import/requirementParser";

/** codes that appear ONLY with a trailing "*" in the tree (never as a hard leaf) */
function softOnlyCodes(node: ReqNode | null, hard = new Set<string>(), soft = new Set<string>()) {
  if (!node) return soft;
  if (node.op === "COURSE") {
    if (node.code) (node.soft ? soft : hard).add(node.code);
  } else for (const it of node.items ?? []) softOnlyCodes(it, hard, soft);
  for (const h of hard) soft.delete(h);
  return soft;
}
import { normalizeCode } from "./import/normalizeCode";
import { requirementCandidates, loadRegistroDictionary } from "./requirementSources";
import { resolveRequirement } from "./requirementResolve";
import { sectionNote as sectionNoteOf, type SectionVariant } from "./pairing/sectionRequirements";

function placeholderId(kind: string | null, semester: number, n: number): string {
  return `ph-${(kind ?? "slot").toLowerCase()}-s${semester}-${n}`;
}

export async function buildCatalogPayload(slug: string): Promise<CatalogPayload | null> {
  const catalog = await prisma.catalog.findUnique({
    where: { slug },
    include: {
      courses: {
        orderBy: { sortIndex: "asc" },
        include: {
          course: { include: { offerings: true } },
        },
      },
      requirementNodes: { orderBy: [{ semester: "asc" }, { sortIndex: "asc" }] },
    },
  });
  if (!catalog) return null;

  // stable ids + the catalog's own code set (for edge filtering)
  const phCounters = new Map<string, number>();
  const rows = catalog.courses.map((cc) => {
    let id: string;
    let codeNormalized: string;
    if (cc.isPlaceholder) {
      const key = `${cc.placeholderKind}-${cc.suggestedSemester}`;
      const n = (phCounters.get(key) ?? 0) + 1;
      phCounters.set(key, n);
      id = placeholderId(cc.placeholderKind, cc.suggestedSemester, n);
      codeNormalized = normalizeCode(cc.displayCode) || id;
    } else {
      codeNormalized = cc.course?.normalizedCode ?? normalizeCode(cc.displayCode);
      id = codeNormalized;
    }
    return { cc, id, codeNormalized };
  });

  const catalogCodes = new Set(rows.map((r) => r.codeNormalized));
  const idByCode = new Map(rows.map((r) => [r.codeNormalized, r.id]));

  const registro = await loadRegistroDictionary(
    rows.filter((r) => !r.cc.isPlaceholder).map((r) => r.codeNormalized)
  );

  const courses: Course[] = rows.map(({ cc, id, codeNormalized }) => {
    // Requirements follow ONE priority (lib/requirementResolve.ts): live API
    // for this term → the plan's document data → the Registro upload → the
    // API data of another term. An empty source is skipped.
    const off = cc.course?.offerings?.find((o) => o.term === catalog.term);
    const candidates = cc.isPlaceholder
      ? requirementCandidates(cc, null, null, [])
      : requirementCandidates(
          cc,
          off ?? null,
          registro.get(codeNormalized) ?? null,
          (cc.course?.offerings ?? []).filter((o) => o.term !== catalog.term)
        );
    const pre = resolveRequirement("prereq", candidates);
    const co = resolveRequirement("coreq", candidates);
    const prereqTree = pre.tree;
    const prereqSource: RequirementSource = pre.source;
    const prereqText = pre.text;
    const coreqTree = co.tree;
    const coreqSource: RequirementSource = co.source;
    // sections that ask for other requirements than the ones shown — only
    // when what students see comes from this term's API
    const sectionNote =
      !cc.isPlaceholder && (pre.source === "api" || co.source === "api")
        ? sectionNoteOf((off?.detailsVariants as SectionVariant[] | null) ?? null)
        : null;

    const apiCoreq =
      (off?.apiCoreq as { normalizedCode: string; title: string }[] | null) ?? [];
    const coreqTitles: Record<string, string> = {};
    for (const c of apiCoreq) {
      if (c?.normalizedCode) coreqTitles[c.normalizedCode] = c.title ?? "";
    }
    const restrictions = (off?.restrictions as Restriction[] | null) ?? [];

    const allPrereq = [...collectCourseCodes(prereqTree)];
    const prereqCourseIds = allPrereq
      .filter((c) => catalogCodes.has(c))
      .map((c) => idByCode.get(c)!)
      .filter(Boolean);
    const prereqExternal = allPrereq.filter((c) => !catalogCodes.has(c));
    const concurrentPrereqIds = [...softOnlyCodes(prereqTree)]
      .filter((c) => catalogCodes.has(c))
      .map((c) => idByCode.get(c)!)
      .filter(Boolean);

    const allCoreq = [...collectCourseCodes(coreqTree)];
    const coreqCourseIds = allCoreq
      .filter((c) => catalogCodes.has(c))
      .map((c) => idByCode.get(c)!)
      .filter(Boolean);
    const coreqExternal = allCoreq.filter((c) => !catalogCodes.has(c));

    return {
      id,
      code: cc.displayCode,
      codeNormalized,
      name: cc.name,
      credits: cc.credits,
      semester: cc.suggestedSemester,
      type: cc.courseType as Course["type"],
      category: isCourseCategory(cc.category) ? cc.category : null,
      isPlaceholder: cc.isPlaceholder,
      placeholderKind: cc.placeholderKind,
      placeholderLabel: cc.placeholderLabel,
      description: cc.course?.description ?? null,
      prereqText,
      coreqText: co.text,
      prereqTree,
      prereqCourseIds,
      concurrentPrereqIds,
      prereqExternal,
      coreqTree,
      coreqCourseIds,
      coreqExternal,
      prereqSource,
      coreqSource,
      prereqSourceTerm: pre.sourceTerm,
      coreqSourceTerm: co.sourceTerm,
      coreqTitles,
      sectionNote,
      restrictions,
      minCredits: cc.isPlaceholder ? null : (cc.course?.minCredits ?? null),
      minCreditsSemesters: cc.isPlaceholder ? null : (cc.course?.minCreditsSemesters ?? null),
      lastOfferedTerm: cc.course?.lastOfferedTerm ?? null,
      nextOfferingTerm: cc.course?.nextOfferingTerm ?? null,
      programRestriction: cc.isPlaceholder ? null : (cc.course?.programRestriction ?? null),
      levelRestriction: cc.isPlaceholder ? null : (cc.course?.levelRestriction ?? null),
      offeringProjection: cc.isPlaceholder ? null : (cc.course?.offeringProjection ?? null),
    };
  });

  // --- non-course graduation requirements (RequirementNode rows, DB-editable):
  //     each becomes a 0-credit node; courses point at it either by explicit
  //     linkedCourseCodes or by autoLinkRegex matching an external prereq code ---
  const requirementNodes: RequirementNodeDTO[] = [];
  for (const rn of catalog.requirementNodes) {
    const linked = new Set(
      ((rn.linkedCourseCodes as string[] | null) ?? []).map(String)
    );
    // rows bootstrapped before 2026-11 carry the old regex, which also caught
    // LENG 1512 (Spanish writing) — read them as the English-only one
    const re = safeRe(rn.autoLinkRegex === LEGACY_ENGLISH_REQ_CODE_SOURCE ? ENGLISH_REQ_CODE_RE.source : rn.autoLinkRegex);
    for (const c of courses) {
      let attach = linked.has(c.codeNormalized);
      if (re && c.prereqExternal.some((code) => re.test(code))) {
        attach = true;
        c.prereqExternal = c.prereqExternal.filter((code) => !re.test(code));
      }
      if (attach && !c.prereqCourseIds.includes(rn.key)) {
        c.prereqCourseIds = [...c.prereqCourseIds, rn.key];
      }
    }
    courses.push({
      id: rn.key,
      code: "REQUISITO",
      codeNormalized: rn.key,
      name: rn.label,
      credits: rn.credits,
      semester: rn.semester,
      type: "complementaria",
      isPlaceholder: true,
      placeholderKind: "REQING",
      placeholderLabel: rn.label,
      prereqText: "",
      coreqText: "",
      prereqTree: null,
      prereqCourseIds: [],
      prereqExternal: [],
      coreqTree: null,
      coreqCourseIds: [],
      coreqExternal: [],
      prereqSource: null,
      coreqSource: null,
      coreqTitles: {},
      restrictions: [],
      requirementAttestationId: rn.attestationId,
      requirementInfoUrl: rn.infoUrl,
      requirementDescription: rn.description,
    });
    requirementNodes.push({
      key: rn.key,
      label: rn.label,
      description: rn.description,
      infoUrl: rn.infoUrl,
      credits: rn.credits,
      semester: rn.semester,
      sortIndex: rn.sortIndex,
      attestationId: rn.attestationId,
      linkedCourseCodes: [...linked],
    });
  }

  // the two periods a student can look at: the calendar's and the one the
  // official load opened for planning (before any load: the next regular one)
  const current = termFromDate();
  const planning = (await planningTermSetting()) ?? (catalog.term > current ? catalog.term : planTerm());
  const offeringsFor = (term: string): Record<string, OfferingBadge> => {
    const out: Record<string, OfferingBadge> = {};
    for (const { cc, codeNormalized } of rows) {
      if (cc.isPlaceholder || !cc.course) continue;
      const off = cc.course.offerings.find((o) => o.term === term);
      if (!off) continue;
      const min = off.seatsAvailableMin;
      const max = off.seatsAvailableMax;
      out[codeNormalized] = {
        offered: off.offered,
        sectionCount: off.sectionCount,
        seatsAvailable: min != null && max != null ? [min, max] : undefined,
        attrs: (off.attrs as string[] | null) ?? [],
        ptrm: (off.ptrmSet as string[] | null) ?? [],
        syncFailed: off.source !== "archivo" && (cc.pairingStatus === "sync_failed" || !!off.syncError),
        source: off.source,
      };
    }
    return out;
  };
  // offerings for this catalog's term, keyed by codeNormalized
  const offerings = offeringsFor(catalog.term);
  const offeringsByTerm: Record<string, Record<string, OfferingBadge>> = {};
  for (const t of new Set([current, planning, catalog.term])) offeringsByTerm[t] = t === catalog.term ? offerings : offeringsFor(t);

  const siblings = sortCatalogs(
    await prisma.catalog.findMany({
      where: { status: "published", NOT: { slug } },
      select: { slug: true, variantLabel: true, programName: true },
      orderBy: [{ programCode: "asc" }, { slug: "asc" }],
    })
  );

  const electiveRows = await prisma.elective.findMany({ orderBy: { name: "asc" } });
  const electives: ElectiveDTO[] = electiveRows.map((e) => ({
    id: e.id,
    name: e.name,
    code: e.code,
    level: e.level as ElectiveDTO["level"],
    ciclo: e.ciclo,
    roles: e.roles as unknown as ElectiveDTO["roles"],
    isCursoIntegrador: !!e.isCursoIntegrador,
    offeredTerms: (e.offeredTerms as unknown as string[] | null) ?? [],
    frequency: (e.frequency as ElectiveDTO["frequency"]) ?? null,
    lastOfferedTerm: e.lastOfferedTerm,
    registroCredits: e.registroCredits,
    registroPrereqText: e.registroPrereqText,
    minCredits: e.minCredits,
    nextOfferingTerm: e.nextOfferingTerm,
    registroLevel: e.registroLevel,
    attrs: (e.attrs as unknown as ElectiveDTO["attrs"]) ?? null,
    programRestriction: e.programRestriction,
    projection: e.projection,
    coreqText: e.coreqText,
  }));

  // names for every code a requirement mentions ("Aún no: necesitas …")
  const mentioned = new Set<string>();
  for (const c of courses) {
    for (const code of collectCourseCodes(c.prereqTree)) mentioned.add(code);
    for (const code of collectCourseCodes(c.coreqTree)) mentioned.add(code);
  }
  for (const e of electives) for (const code of collectCourseCodes(parseRequirement(e.registroPrereqText ?? ""))) mentioned.add(code);
  const codeNames: Record<string, string> = {};
  if (mentioned.size) {
    try {
      for (const n of await prisma.codeName.findMany({ where: { code: { in: [...mentioned] } }, select: { code: true, name: true } }))
        codeNames[n.code] = n.name;
    } catch {
      /* table not migrated yet */
    }
    for (const c of courses) if (mentioned.has(c.codeNormalized) && !c.isPlaceholder) codeNames[c.codeNormalized] = c.name;
  }

  return {
    generatedAt: new Date().toISOString(),
    catalog: {
      slug: catalog.slug,
      programCode: catalog.programCode,
      programName: catalog.programName,
      variantLabel: catalog.variantLabel,
      term: catalog.term,
      status: catalog.status,
      accentColor: catalog.accentColor,
      tagline: catalog.tagline,
      subtitle: catalog.subtitle,
      imagePath: catalog.imagePath,
    },
    program: {
      code: catalog.programCode,
      name: catalog.programName,
      catalogLabel: [catalog.variantLabel, `CBU3 · ${termLabel(catalog.term)}`].filter(Boolean).join(" · "),
    },
    courses,
    offerings,
    siblings,
    electives,
    rules: withRuleDefaults(
      ((catalog.rules as CatalogRules | null) ?? { gates: [], attestations: [] }) as CatalogRules,
      catalog
    ),
    requirementNodes,
    terms: { current, planning },
    offeringsByTerm,
    codeNames,
  };
}
