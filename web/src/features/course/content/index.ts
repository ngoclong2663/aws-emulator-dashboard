import "server-only";

import { lessonHref, quizHref, unitHref, unitQuizSet } from "../lib/links";
import { designSchema, type TDesign } from "@/features/designer/model/design";

import { gradeDesign, labSchema, selectorsOf, type TLab, unknownOptions } from "../model/lab";
import { courseSchema, quizSchema, type TCourse, type TLessonMeta, type TQuestion, type TUnit, unitSchema } from "../model/schema";
import { answerKeyOf, type TAnswerKey } from "../model/score";
import type { TLessonLink, TQuestionSet, TUnitSummary } from "../model/types";
import courseJson from "./saa-c03/course.json";

/**
 * The SAA-C03 course, bundled when the app is built (import.meta.glob: no file is read while it
 * runs) and checked against the schemas. A mistake throws, with the file it's in, so the build fails.
 */

const labFiles = import.meta.glob<unknown>("./saa-c03/labs/*.json", { eager: true, import: "default" });
const unitFiles = import.meta.glob<unknown>("./saa-c03/units/*/unit.json", { eager: true, import: "default" });
const quizFiles = import.meta.glob<unknown>("./saa-c03/units/*/quiz.json", { eager: true, import: "default" });
/** A text module's contents: the module may be the string itself or have it as its default export (dev and build differ). */
function textOf(module: unknown): string | undefined {
  if (typeof module === "string") return module;
  const inner = (module as { default?: unknown } | null)?.default;
  return typeof inner === "string" ? inner : undefined;
}

// Keys may carry the query ("…/sqs.md?raw"): the lookups below use the path alone.
const lessonFiles: Record<string, string | undefined> = Object.fromEntries(
  Object.entries(import.meta.glob<unknown>("./saa-c03/units/*/*.md", { eager: true, query: "?raw" })).map(([key, module]) => [key.replace(/\?.*$/u, ""), textOf(module)]),
);

type TLoadedUnit = TUnit & { folder: string; bodies: Map<string, string>; questions: TQuestion[] };

function fail(file: string, problem: string): never {
  throw new Error(`Course content: ${file}: ${problem}`);
}

function parsed<T>(file: string, result: { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }): T {
  if (result.success) return result.data;
  fail(file, result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; "));
}

function loadLabs(course: TCourse): TLab[] {
  const labs: TLab[] = [];
  for (const [file, json] of Object.entries(labFiles)) {
    const lab = parsed(file, labSchema.safeParse(json));
    if (file !== `./saa-c03/labs/${lab.id}.json`) fail(file, `the file should be named ${lab.id}.json`);
    if (!course.outline.some((o) => o.number === lab.unit)) fail(file, `unit ${lab.unit} isn't in course.json's outline`);
    lab.requirements.forEach((r, i) => {
      for (const s of selectorsOf(r.check)) {
        const unknown = unknownOptions(s);
        if (unknown.length) fail(file, `requirement ${i + 1}: a ${s.kind} has no option ${unknown.join(", ")}`);
      }
    });
    const design = parsed(`${file} (solution.design)`, designSchema.safeParse(lab.solution.design)) as TDesign;
    if (design.region !== lab.region) fail(file, "the solution's region isn't the lab's");
    // Check my deployed stack reads the emulator's region only (us-east-1 unless it was started with another).
    if (lab.region !== "us-east-1") fail(file, "labs use us-east-1, the region the console reads deployed stacks from");
    const withSolution = { ...lab, solution: { notes: lab.solution.notes, design } };
    // The solution must pass every requirement; the cost can only be checked with prices (the UI test does).
    const grade = gradeDesign(withSolution, design, { unavailable: "not priced at build time" });
    grade.results.forEach((r, i) => {
      if (r.status === "fail") fail(file, `the solution fails requirement ${i + 1} (${lab.requirements[i]?.text}): ${r.detail}`);
    });
    labs.push(withSolution);
  }
  return labs.sort((a, b) => a.unit - b.unit || a.id.localeCompare(b.id));
}

function load(): { course: TCourse; units: TLoadedUnit[]; labs: TLab[] } {
  const course = parsed("course.json", courseSchema.safeParse(courseJson));
  const units: TLoadedUnit[] = [];
  const questionIds = new Set<string>();
  for (const [file, json] of Object.entries(unitFiles)) {
    const folder = file.split("/").at(-2) ?? "";
    const unit = parsed(file, unitSchema.safeParse(json));
    if (folder !== `${String(unit.number).padStart(2, "0")}-${unit.slug}`) fail(file, `the folder should be ${String(unit.number).padStart(2, "0")}-${unit.slug}`);
    if (!course.outline.some((o) => o.number === unit.number && o.slug === unit.slug)) fail(file, "the unit isn't in course.json's outline");
    const bodies = new Map<string, string>();
    for (const lesson of unit.lessons) {
      const body = lessonFiles[`./saa-c03/units/${folder}/${lesson.id}.md`];
      if (typeof body !== "string") fail(file, `lesson ${lesson.id} has no ${lesson.id}.md (found: ${Object.entries(lessonFiles).map(([k, v]) => `${k} ${typeof v}`).join(", ") || "no lesson files"})`);
      if (bodies.has(lesson.id)) fail(file, `lesson ${lesson.id} is listed twice`);
      bodies.set(lesson.id, body);
    }
    for (const md of Object.keys(lessonFiles).filter((f) => f.startsWith(`./saa-c03/units/${folder}/`))) {
      const id = md.split("/").at(-1)?.replace(/\.md$/u, "") ?? "";
      if (!bodies.has(id)) fail(md, "the lesson isn't listed in unit.json");
    }
    const quizFile = `./saa-c03/units/${folder}/quiz.json`;
    const questions = quizFiles[quizFile] === undefined ? [] : parsed(quizFile, quizSchema.safeParse(quizFiles[quizFile]));
    for (const q of questions) {
      if (questionIds.has(q.id)) fail(quizFile, `question ${q.id} is used twice`);
      questionIds.add(q.id);
      if (!q.id.startsWith(`q-${String(unit.number).padStart(2, "0")}-`)) fail(quizFile, `question ${q.id} should start with q-${String(unit.number).padStart(2, "0")}-`);
      if (q.lesson && !bodies.has(q.lesson)) fail(quizFile, `question ${q.id} points to lesson ${q.lesson}, which isn't in this unit`);
    }
    units.push({ ...unit, folder, bodies, questions });
  }
  units.sort((a, b) => a.number - b.number);
  return { course, units, labs: loadLabs(course) };
}

const CONTENT = load();

export const COURSE: TCourse = CONTENT.course;

const lessonLink = (unit: TUnit, lesson: TLessonMeta): TLessonLink => ({ id: lesson.id, title: lesson.title, href: lessonHref(unit.slug, lesson.id) });

export function unitBySlug(slug: string): TUnit | null {
  return CONTENT.units.find((u) => u.slug === slug) ?? null;
}

/** Every written unit, in order. */
export function writtenUnits(): TUnit[] {
  return CONTENT.units;
}

/** The whole outline, with what's written of each unit. */
export function unitSummaries(): TUnitSummary[] {
  return COURSE.outline.map((o) => {
    const unit = CONTENT.units.find((u) => u.number === o.number);
    return {
      number: o.number,
      slug: o.slug,
      title: o.title,
      tasks: o.tasks,
      lessons: unit ? unit.lessons.map((l) => lessonLink(unit, l)) : [],
      quizSet: unit && unit.questions.length ? unitQuizSet(unit.slug) : null,
      questions: unit?.questions.length ?? 0,
    };
  });
}

export function lessonOf(unitSlug: string, lessonId: string): { unit: TUnit; lesson: TLessonMeta; body: string; index: number } | null {
  const unit = CONTENT.units.find((u) => u.slug === unitSlug);
  const index = unit?.lessons.findIndex((l) => l.id === lessonId) ?? -1;
  if (!unit || index < 0) return null;
  return { unit, lesson: unit.lessons[index] as TLessonMeta, body: unit.bodies.get(lessonId) ?? "", index };
}

export const lessonLinks = (unit: TUnit): TLessonLink[] => unit.lessons.map((l) => lessonLink(unit, l));

export const unitLabel = (unit: Pick<TUnit, "number" | "title">) => `Unit ${unit.number}: ${unit.title}`;

const DOMAIN_NAMES: Record<number, string> = Object.fromEntries(COURSE.domains.map((d) => [d.number, d.name]));

/** A question set by its ID (`unit-<slug>` for a unit's quiz); null when there's none. */
export function questionSet(id: string): TQuestionSet | null {
  const unit = CONTENT.units.find((u) => unitQuizSet(u.slug) === id);
  if (!unit || unit.questions.length === 0) return null;
  return {
    id,
    title: `${unitLabel(unit)}: quiz`,
    backHref: unitHref(unit.slug),
    backLabel: unitLabel(unit),
    retryHref: quizHref(unit.slug),
    questions: unit.questions,
    lessons: Object.fromEntries(unit.lessons.map((l) => [l.id, lessonLink(unit, l)])),
    domains: DOMAIN_NAMES,
  };
}

/** Every written question's domain and correct options, by ID. */
export function answerKey(): TAnswerKey {
  return answerKeyOf(CONTENT.units.flatMap((u) => u.questions));
}

/** Every question set's ID and title, for the course page's list of attempts. */
export function questionSetTitles(): Record<string, string> {
  return Object.fromEntries(CONTENT.units.filter((u) => u.questions.length).map((u) => [unitQuizSet(u.slug), `${unitLabel(u)}: quiz`]));
}

/** Every lab, by unit. */
export function allLabs(): TLab[] {
  return CONTENT.labs;
}

export function labById(id: string): TLab | null {
  return CONTENT.labs.find((l) => l.id === id) ?? null;
}

/** A lab without its solution: what the designer is sent. */
export function labBrief(id: string): Omit<TLab, "solution"> | null {
  const lab = labById(id);
  return lab ? (Object.fromEntries(Object.entries(lab).filter(([key]) => key !== "solution")) as Omit<TLab, "solution">) : null;
}

/** A lab's unit: its label, and its page once the unit is written. */
export function labUnit(lab: Pick<TLab, "unit">): { label: string; href: string | null } {
  const o = COURSE.outline.find((x) => x.number === lab.unit);
  const written = CONTENT.units.find((u) => u.number === lab.unit);
  return { label: o ? unitLabel(o) : `Unit ${lab.unit}`, href: written ? unitHref(written.slug) : null };
}

/** What the course and unit pages list of a lab. */
export type TLabSummary = Pick<TLab, "id" | "title" | "unit" | "minutes" | "tasks"> & { practical: boolean; unitLabel: string };

export function labSummaries(): TLabSummary[] {
  return CONTENT.labs.map((l) => ({
    id: l.id,
    title: l.title,
    unit: l.unit,
    minutes: l.practical?.minutes ?? l.minutes,
    tasks: l.tasks,
    practical: Boolean(l.practical),
    unitLabel: labUnit(l).label,
  }));
}
