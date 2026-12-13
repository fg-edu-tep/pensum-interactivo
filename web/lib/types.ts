// Ported from app/src/lib/types.ts, extended with the offering/catalog-payload
// shapes the Next.js version adds. The Course / ReqNode shapes are unchanged so
// availability.ts and the React Flow graph keep working as-is.

import type { CourseCategory } from "./courseCategory";

export type CourseType =
  | "nucleo"
  | "electiva"
  | "cbu"
  | "complementaria"
  | "proyecto";

export interface ReqNode {
  op: "AND" | "OR" | "COURSE";
  items?: ReqNode[];
  code?: string;
  soft?: boolean;
}

/** An enrollment restriction from /api/courseDetails. Informational only — the
 * app never blocks a course on these. */
export interface Restriction {
  type: string; // "NIVEL" | "PROGRAMA" | ...
  ind: string; // "INCLUYE(SOLO)" | "EXCLUYE" | ...
  desc: string[]; // ["PREGRADO"]
}

/** Where a course's requirement data came from, in priority order (see
 * lib/requirementResolve.ts): the live API for the plan's term, the plan's
 * document data, the Registro upload, the API data of another term. */
export type RequirementSource = "api" | "document" | "registro" | "api-history" | null;

export interface Course {
  id: string;
  code: string;
  codeNormalized: string;
  name: string;
  credits: number;
  semester: number;
  type: CourseType;
  /** map group from the department's TIPO (lib/courseCategory.ts); null →
   * derived from `type` (components/explorer/format.ts groupOf) */
  category?: CourseCategory | null;
  isPlaceholder: boolean;
  /** placeholder taxonomy from the import (CBU|ELECTIVA|EFI|CLE|DEPT|CODEX|CI) */
  placeholderKind?: string | null;
  placeholderLabel?: string | null;
  /** catalog description (smartcatalogiq scraper), when available */
  description?: string | null;
  prereqText: string;
  coreqText: string;
  prereqTree: ReqNode | null;
  prereqCourseIds: string[];
  /** subset of `prereqCourseIds` marked "*" in Registro: may be taken the same
   * term (rendered dashed like a corequisite, doesn't hard-block) */
  concurrentPrereqIds?: string[];
  prereqExternal: string[];
  /** parsed corequisite tree — courses that may be taken the same term (or earlier) */
  coreqTree: ReqNode | null;
  coreqCourseIds: string[];
  /** coreq codes not in this catalog (labs/practices like "IELE 1118L") */
  coreqExternal: string[];
  /** which source won for prereq/coreq (lib/requirementResolve.ts), null when
   * no source has data */
  prereqSource?: RequirementSource;
  coreqSource?: RequirementSource;
  /** the term/period of that source's data, when it has one ("202610") */
  prereqSourceTerm?: string | null;
  coreqSourceTerm?: string | null;
  /** title per coreq code, when known from the API ("IELE2002L" → "LAB. …") */
  coreqTitles?: Record<string, string>;
  /** when the API's sections ask for different requirements: what the other
   * sections ask (lib/pairing/sectionRequirements.ts sectionNote), else null */
  sectionNote?: string | null;
  /** enrollment restrictions (informational, from the API) */
  restrictions?: Restriction[];
  /** approved credits required before taking it: Registro's "excluye
   * semestres 1–n" restriction read as 15 × n credits (lib/restrictionCredits.ts) */
  minCredits?: number | null;
  /** the excluded-semester count behind `minCredits` (for "equivale a n semestres") */
  minCreditsSemesters?: number | null;
  /** newest Registro period it was taught in (≤ the plan's term) */
  lastOfferedTerm?: string | null;
  /** next planned offering, from the department's planning file / admin */
  nextOfferingTerm?: string | null;
  /** Registro "Restricción de programa" / "de nivel" (official load) —
   * lib/import/official/programRestriction.ts reads them */
  programRestriction?: string | null;
  levelRestriction?: string | null;
  /** the bag's raw PROXIMO: "SEM" | "NODEF" | "202810" | null */
  offeringProjection?: string | null;
  /** for a RequirementNode-backed slot: which attestation flips its "cumplido"
   * state, plus its editable info text/link (all from the DB row) */
  requirementAttestationId?: string | null;
  requirementInfoUrl?: string | null;
  requirementDescription?: string | null;
}

/** One editable non-course graduation requirement (RequirementNode row). */
export interface RequirementNodeDTO {
  key: string;
  label: string;
  description: string | null;
  infoUrl: string | null;
  credits: number;
  semester: number;
  sortIndex: number;
  attestationId: string | null;
  linkedCourseCodes: string[];
}

export type AvailabilityStatus =
  | "approved"
  | "available"
  | "one-away"
  | "blocked";

/** How a selected course relates to a course it helps unlock:
 *  "sole" — it is the only in-catalog prerequisite still missing;
 *  "among" — one of several; null — not on the prerequisite path. */
export type UnlockRelation = "sole" | "among" | null;

// ---------- new: live-offering + catalog payload ----------

/** Per-course summary of this term's offering, derived from the Uniandes API. */
export interface OfferingBadge {
  offered: boolean;
  sectionCount: number;
  /** [min, max] free seats across sections, when known. */
  seatsAvailable?: [min: number, max: number];
  attrs: string[]; // e.g. ["EPSI", "VIRT"]
  ptrm: string[]; // e.g. ["8A", "16"]
  /** true when the last sync attempt failed and this data may be stale/absent. */
  syncFailed?: boolean;
  /** "api" (live) | "archivo" (the official load's requisitos / projection) */
  source?: string;
}

/** One elective course from the "BOLSA DE ELECTIVAS" spreadsheets. */
export interface RoleCell {
  norm: string | null;
  raw: string;
}
export interface ElectiveDTO {
  id: number;
  name: string;
  code: string | null;
  level: "pregrado" | "maestria" | "other";
  ciclo: string | null;
  roles: {
    eleFrom2024: RoleCell;
    elcFrom2024: RoleCell;
    eleUntil2023: RoleCell;
    elcUntil2023: RoleCell;
  };
  /** counts toward the "Curso Integrador" slot ("ES CURSO INTEGRADOR" in the bag) */
  isCursoIntegrador: boolean;
  offeredTerms: string[];
  /** usual offering ("SE DICTA" in the bag, else derived from Registro) */
  frequency?: "s1" | "s2" | "both" | "biennial" | null;
  /** newest Registro period it was taught in (≤ the seed term) */
  lastOfferedTerm?: string | null;
  /** Registro data at that period — the fallback when this term's API has none */
  registroCredits?: number | null;
  registroPrereqText?: string | null;
  /** Registro's "excluye semestres 1–n" restriction as 15 × n approved credits */
  minCredits?: number | null;
  /** next planned offering (department planning file / admin) */
  nextOfferingTerm?: string | null;
  /** Registro's "Restricción de nivel" ("INCLUYE MAGISTER" = master's only) */
  registroLevel?: string | null;
  /** official bag (BOLSAS): independent attributes per program */
  attrs?: Record<"IELE" | "IELC" | "MIELE" | "MIELC", ElectiveProgramAttrs> | null;
  /** Registro "Restricción de programa" (MAIA courses: only some master's) */
  programRestriction?: string | null;
  /** the bag's raw PROXIMO: "SEM" | "NODEF" | "202810" | null */
  projection?: string | null;
  coreqText?: string | null;
}

export interface ElectiveProgramAttrs {
  obligatoria: boolean;
  electiva: boolean;
  integrador: boolean;
  profundizacion: boolean;
}

/** Synthetic node for the English-reading graduation requirement (point 5).
 * Not a real offered course; its "approved" state IS the `idioma` attestation. */
export const ENGLISH_REQ_ID = "req-lectura-ingles";
export const ENGLISH_ATTESTATION_ID = "idioma";
export const INTERNACIONALIZACION_ATTESTATION_ID = "internacionalizacion";
export const SABERPRO_ATTESTATION_ID = "saberpro";
/** prereq codes that mean "the English reading requirement" */
// Only the ENGLISH codes: LENG 2999 (requisito lectura inglés), LENG 1156
// (English 06), LENG 1103 (Inglés 3), ENGL7, INLE4, RLEC1, RLEN1. LENG 1512 /
// LENG 1501 are the SPANISH writing requirement (with ESCR 1102 and CCOM 1100)
// and must not light up the English node (fixed 2026-11-02, Fundamentos de
// electrónica showed "lectura en inglés").
export const ENGLISH_REQ_CODE_RE = /^(LENG(1103|1156|2999)|ENGL|RLEC|RLEN|INLE|IDIO)/;
/** the pre-2026-11 regex, still stored in older RequirementNode rows */
export const LEGACY_ENGLISH_REQ_CODE_SOURCE = "^(LENG|ENGL|RLEC|IDIO)";
/** the Spanish writing requirement's codes (Registro OR-groups them) */
export const SPANISH_WRITING_CODE_RE = /^(ESCR|LENG1512|LENG1501|LITE1611|LITE1622|CCOM1100)/;

// ---------- admin progression rules ----------

/** A self-attested, non-course requirement (language, military service, …). */
export interface Attestation {
  id: string;
  label: string;
  description?: string;
  /** "Más información" link shown in the Checklist de grado */
  infoUrl?: string;
  /** courses whose prereq tree references a code matching this regex are locked
   * until the student checks this attestation (covers "language requirement") */
  autoGatePrereqRegex?: string;
}

/** All sub-conditions present must hold (AND). */
export interface GateCondition {
  /** every catalog course whose codeNormalized matches this regex must be approved */
  allApprovedMatching?: string;
  /** every non-placeholder course with suggestedSemester <= N must be approved */
  maxApprovedSemester?: number;
  /** total approved credits must be >= N */
  minCredits?: number;
  /** the given attestation must be checked */
  attestationId?: string;
}

/** "You can't take course X until <condition>." */
export interface GateRule {
  id: string;
  label: string; // shown on the locked course + in the side panel
  /** which courses this rule locks. `placeholderKinds` selects pensum SLOTS
   * (EFI, ELECTIVA, CLE, CI, CBU…) for a credit threshold — a soft "not yet"
   * state, not a lock (lib/creditUnlocks.ts). Slots are only ever matched by it
   * or by `ids`, never by code regex / semester, so older gates keep their scope. */
  appliesTo: { codeRegex?: string; semesters?: number[]; ids?: string[]; placeholderKinds?: string[] };
  condition: GateCondition;
}

export interface CatalogRules {
  gates: GateRule[];
  attestations: Attestation[];
  /** set once the default credit thresholds (lib/creditUnlocks.ts) were added,
   * so an admin who removes one doesn't get it back */
  creditUnlocksSeeded?: boolean;
  /** set once the 2026-10-22 credit-threshold defaults were removed */
  creditUnlocksRetired?: boolean;
  /** set once the "Requisito segundo idioma" attestation was added (same idea) */
  secondLanguageSeeded?: boolean;
}

/** A real elective a student has dropped into an elective slot (Mi avance mode). */
export interface ElectiveAssignment {
  /** live course code, e.g. "IELE4901" — null when it couldn't be resolved */
  code: string | null;
  title: string;
  credits: number | null;
  sectionCount?: number;
  /** id of the ElectiveDTO chosen from the bag (for re-highlighting the row) */
  electiveId?: number;
  /** half-box electives (lib/electiveBoxes.ts): the 1-credit halves it fills,
   * "<boxId>#0|1", in order; absent for non-box slots (EFI, CI…) */
  halves?: string[];
  /** credits that didn't fit in the remaining elective boxes */
  overflow?: number;
}

/** The denormalized document the student panel consumes for one catalog. */
export interface CatalogPayload {
  generatedAt: string;
  catalog: {
    slug: string;
    programCode: string;
    programName: string;
    variantLabel: string;
    term: string;
    status: string;
    accentColor?: string | null;
    tagline?: string | null;
    subtitle?: string | null;
    imagePath?: string | null;
  };
  /** Kept for PensumExplorer header back-compat with the old PensumData shape. */
  program: { code: string; name: string; catalogLabel: string };
  courses: Course[];
  /** keyed by Course.codeNormalized */
  offerings: Record<string, OfferingBadge>;
  /** sibling variants of the same/other program, for the picker menu */
  siblings: { slug: string; variantLabel: string; programName: string }[];
  /** full elective pool; the side-panel picker filters this client-side */
  electives: ElectiveDTO[];
  /** admin-defined progression rules (gates + attestations) */
  rules: CatalogRules;
  /** non-course graduation requirements (also present in `courses` as nodes) */
  requirementNodes: RequirementNodeDTO[];
  /** the two periods a student can look at (agreed 2026-10-29): the current
   * one (calendar) and the planning one (declared at the official load) */
  terms?: { current: string; planning: string };
  /** offering per period, keyed like `offerings` (which is the planning one) */
  offeringsByTerm?: Record<string, Record<string, OfferingBadge>>;
  /** code → course name, for every code a requirement mentions (official load) */
  codeNames?: Record<string, string>;
}
