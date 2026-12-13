// Sections of one course can ask for different requirements: at Uniandes the
// lettered MATE sections (magistrales) also ask for their complementary
// section "MATE 1214C*" at the same time, the numbered ones don't. The planner
// shows the requirements most sections share, and a note for the others.
//
// Pure: no I/O. Used by pairCatalog (sync) and catalogPayload / MCP (note).

import { compareTrees } from "../discrepancy/compare";
import { collectCourseCodes } from "../import/requirementParser";
import type { ReqNode } from "../types";

/** One section's requirements, as read from /api/courseDetails. */
export interface SectionRequirements {
  section: string; // "A", "1"…
  nrc: string;
  prereqText: string | null;
  prereqTree: ReqNode | null;
  coreqCodes: string[]; // normalized, e.g. "IELE2002L"
}

/** Sections that ask for the same requirements. */
export interface SectionVariant {
  sections: string[];
  nrcs: string[];
  prereqText: string | null;
  prereqTree: ReqNode | null;
  coreqCodes: string[];
}

const sameCoreqs = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function sameRequirements(a: SectionRequirements | SectionVariant, b: SectionRequirements | SectionVariant): boolean {
  return compareTrees(a.prereqTree, b.prereqTree).relation === "same" && sameCoreqs(a.coreqCodes, b.coreqCodes);
}

/**
 * Group sections by their requirements. The first variant is the one most
 * sections share (on a tie, the one holding the section listed first by the
 * API). Returns a single variant when every section agrees.
 */
export function groupSections(sections: SectionRequirements[]): SectionVariant[] {
  const groups: (SectionVariant & { firstIndex: number })[] = [];
  sections.forEach((s, i) => {
    const g = groups.find((x) => sameRequirements(x, s));
    if (g) {
      g.sections.push(s.section);
      g.nrcs.push(s.nrc);
    } else {
      groups.push({ sections: [s.section], nrcs: [s.nrc], prereqText: s.prereqText, prereqTree: s.prereqTree, coreqCodes: [...s.coreqCodes], firstIndex: i });
    }
  });
  groups.sort((a, b) => b.sections.length - a.sections.length || a.firstIndex - b.firstIndex);
  return groups.map(({ firstIndex: _drop, ...v }) => v);
}

/** "MATE1214C" → "MATE 1214C" */
const spaced = (code: string) => code.replace(/^([A-ZÑ]+)(\d)/, "$1 $2");

function listEs(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

/** Codes a tree marks "*" (may be taken at the same time). */
function softCodes(t: ReqNode | null, out = new Set<string>()): Set<string> {
  if (!t) return out;
  if (t.op === "COURSE") {
    if (t.soft && t.code) out.add(t.code);
  } else for (const i of t.items ?? []) softCodes(i, out);
  return out;
}

/** Every code a variant asks for, with whether it can be taken at the same time. */
function codesOf(v: SectionVariant): Map<string, boolean> {
  const m = new Map<string, boolean>();
  const soft = softCodes(v.prereqTree);
  for (const c of collectCourseCodes(v.prereqTree)) m.set(c, soft.has(c));
  for (const c of v.coreqCodes) m.set(c, true);
  return m;
}

const sectionWord = (n: number) => (n === 1 ? "la sección" : "las secciones");
const askWord = (n: number) => (n === 1 ? "pide" : "piden");

/** How the given codes read in the note: "MATE 1214C (al mismo tiempo)". */
function codeList(codes: string[], concurrent: Map<string, boolean>): string {
  return listEs(codes.map((c) => `${spaced(c)}${concurrent.get(c) ? " (al mismo tiempo)" : ""}`));
}

/**
 * The student-facing note, or null when every section agrees. The first
 * variant is the one shown; each other variant says what its sections ask
 * for in addition, or don't ask for.
 */
export function sectionNote(variants: SectionVariant[] | null | undefined): string | null {
  if (!variants || variants.length < 2) return null;
  const [shown, ...others] = variants;
  const total = variants.reduce((n, v) => n + v.sections.length, 0);
  const shownCodes = codesOf(shown);
  const parts = others.map((v) => {
    const codes = codesOf(v);
    const extra = [...codes.keys()].filter((c) => !shownCodes.has(c));
    const missing = [...shownCodes.keys()].filter((c) => !codes.has(c));
    const who = `${sectionWord(v.sections.length)} ${listEs(v.sections)}`;
    const n = v.sections.length;
    const bits: string[] = [];
    if (extra.length) bits.push(`${askWord(n)} además ${codeList(extra, codes)}`);
    if (missing.length) bits.push(`no ${askWord(n)} ${listEs(missing.map(spaced))}`);
    if (!bits.length) {
      // same courses, combined differently (Y / O, or only the "*")
      const text = (v.prereqText ?? "").replace(/\s+/g, " ").trim() || "ningún requisito";
      bits.push(`${askWord(n)}: ${text}`);
    }
    return `${who.charAt(0).toUpperCase()}${who.slice(1)} ${bits.join(" y ")}`;
  });
  return `Los requisitos dependen de la sección. Se muestran los de ${shown.sections.length} de ${total} secciones. ${parts.join(". ")}.`;
}
