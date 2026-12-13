import test from "node:test";
import assert from "node:assert/strict";
import { parseRequirement } from "../import/requirementParser";
import { reportCourse, summarize, type CourseInput, type OfferingInput } from "../discrepancy/report";
import { differencesView } from "./tools";

const off = (p: Partial<OfferingInput> = {}): OfferingInput => ({
  offered: true, syncError: null, detailsSyncedAt: "2026-12-13T10:00:00.000Z", detailsError: null,
  apiPrereqText: null, apiPrereqTree: null, apiCoreqTree: null, ...p,
});
const course = (code: string, p: Partial<CourseInput> = {}): CourseInput => ({
  catalogCourseId: 1, displayCode: code, code: code.replace(" ", ""), name: code,
  docPrereqText: "IELE 2100", docPrereqTree: parseRequirement("IELE 2100"), docCoreqText: null, docCoreqTree: null,
  manuallyEdited: false, lockedFields: [], offering: off(), ...p,
});
const report = (inputs: CourseInput[]) => {
  const courses = inputs.map(reportCourse);
  return [{ slug: "ielc-cbu3", programName: "", variantLabel: "", status: "published", term: "202710", courses,
    summary: summarize(courses), latestApiSync: null, oldestApiSync: null }];
};

test("list_requirement_differences: courses never synced with the API are listed, not hidden", () => {
  const [v] = differencesView(report([
    // the official load's row: offered, requirements never fetched (IELE 3218 before the fix)
    course("IELE 3218", { offering: off({ detailsSyncedAt: null }) }),
    // synced and agreeing: neither a difference nor missing
    course("IELE 3200", { offering: off({ apiPrereqText: "IELE 2100", apiPrereqTree: parseRequirement("IELE 2100") }) }),
    // not offered this term: expected, only counted
    course("IELE 4010", { offering: off({ offered: false, detailsSyncedAt: null }) }),
    // no offering row at all
    course("IELE 4020", { offering: null }),
  ]));
  assert.deepEqual(v.courses, []);
  assert.deepEqual(v.withoutApiData.coursesByReason, { "no-details": 1, "not-offered": 1, "no-offering": 1 });
  assert.deepEqual(v.withoutApiData.courses.map((c) => [c.code, c.reason, c.fields.join("+")]), [
    ["IELE 3218", "no-details", "prereq+coreq"],
    ["IELE 4020", "no-offering", "prereq+coreq"],
  ]);
  assert.equal(v.withoutApiData.courses[0].reasonLabel, "aún no se traen los requisitos de la API");
});

test("list_requirement_differences: a fully synced plan reports nothing missing", () => {
  const [v] = differencesView(report([course("IELE 3200", { offering: off({ apiPrereqText: "IELE 2100", apiPrereqTree: parseRequirement("IELE 2100") }) })]));
  assert.deepEqual(v.withoutApiData, { coursesByReason: {}, courses: [] });
});
