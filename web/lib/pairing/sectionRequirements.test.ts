import test from "node:test";
import assert from "node:assert/strict";
import { parseRequirement } from "../import/requirementParser";
import { groupSections, sectionNote, type SectionRequirements } from "./sectionRequirements";

const sec = (section: string, prereq: string, coreqCodes: string[] = []): SectionRequirements => ({
  section, nrc: `n${section}`, prereqText: prereq || null, prereqTree: parseRequirement(prereq), coreqCodes,
});
const BASE = "(MATE 1203 O MATE 1204 O MATE 1212)";
const WITH_C = `${BASE} Y MATE 1214C*`;

// MATE 1214, 202710: numbered sections 1-8 vs lettered A-G (+ complementary)
const mate1214 = [
  ...["1", "2", "3", "4", "5", "6", "7", "8"].map((s) => sec(s, BASE)),
  ...["A", "B", "C", "D", "E", "F", "G"].map((s) => sec(s, WITH_C)),
];

test("groupSections: the variant most sections share comes first", () => {
  const v = groupSections(mate1214);
  assert.equal(v.length, 2);
  assert.deepEqual(v[0].sections, ["1", "2", "3", "4", "5", "6", "7", "8"]);
  assert.equal(v[0].prereqText, BASE);
  assert.deepEqual(v[1].sections, ["A", "B", "C", "D", "E", "F", "G"]);
  assert.deepEqual(v[1].nrcs, ["nA", "nB", "nC", "nD", "nE", "nF", "nG"]);
});

test("groupSections: order of the operands and whitespace don't split a group", () => {
  const v = groupSections([sec("1", "IELE 1010 Y MATE 1203"), sec("2", "  MATE 1203 Y IELE 1010 "), sec("3", "MATE 1203 Y IELE 1010")]);
  assert.equal(v.length, 1);
  assert.equal(sectionNote(v), null);
});

test("groupSections: a tie goes to the variant of the section the API lists first", () => {
  const v = groupSections([sec("A", WITH_C), sec("1", BASE), sec("B", WITH_C), sec("2", BASE)]);
  assert.deepEqual(v[0].sections, ["A", "B"]);
});

test("groupSections: corequisites count, the '*' marker counts", () => {
  assert.equal(groupSections([sec("1", "IELE 2002", ["IELE2002L"]), sec("2", "IELE 2002", [])]).length, 2);
  assert.equal(groupSections([sec("1", "IELE 2002*"), sec("2", "IELE 2002")]).length, 2);
});

test("sectionNote: the minority asks for an extra course at the same time (MATE 1214)", () => {
  assert.equal(
    sectionNote(groupSections(mate1214)),
    "Los requisitos dependen de la sección. Se muestran los de 8 de 15 secciones. " +
      "Las secciones A, B, C, D, E, F y G piden además MATE 1214C (al mismo tiempo)."
  );
});

test("sectionNote: the minority doesn't ask for one (MATE 1207)", () => {
  const v = groupSections([...["A", "B", "C", "D", "E", "H"].map((s) => sec(s, "MATE 1214 Y MATE 1207C*")), sec("1", "MATE 1214"), sec("2", "MATE 1214")]);
  assert.equal(
    sectionNote(v),
    "Los requisitos dependen de la sección. Se muestran los de 6 de 8 secciones. Las secciones 1 y 2 no piden MATE 1207C."
  );
});

test("sectionNote: a single section, a corequisite, several variants", () => {
  const v = groupSections([sec("1", "IELE 2002", ["IELE2002L"]), sec("2", "IELE 2002", ["IELE2002L"]), sec("3", "IELE 2002"), sec("4", "IELE 2002 Y FISI 1528", ["IELE2002L"])]);
  assert.equal(
    sectionNote(v),
    "Los requisitos dependen de la sección. Se muestran los de 2 de 4 secciones. " +
      "La sección 3 no pide IELE 2002L. La sección 4 pide además FISI 1528."
  );
});

test("sectionNote: same courses combined differently → the section's own expression", () => {
  const v = groupSections([sec("1", "IELE 1010 Y MATE 1203"), sec("2", "IELE 1010 Y MATE 1203"), sec("3", "IELE 1010 O MATE 1203")]);
  assert.equal(
    sectionNote(v),
    "Los requisitos dependen de la sección. Se muestran los de 2 de 3 secciones. La sección 3 pide: IELE 1010 O MATE 1203."
  );
});

test("sectionNote: nothing to say without variants", () => {
  assert.equal(sectionNote(null), null);
  assert.equal(sectionNote([]), null);
  assert.equal(sectionNote(groupSections([sec("1", BASE)])), null);
});
