import "server-only";

import { EXAMS_HREF, examHref, examSet, lessonHref, MISSED_HREF, missedHref, missedSet, quizHref, unitHref, unitQuizSet } from "../lib/links";
import { designSchema, type TDesign } from "@/features/designer/model/design";

import { gradeDesign, labSchema, selectorsOf, type TLab, unknownOptions } from "../model/lab";
import { courseSchema, examSchema, quizSchema, type TCourse, type TExam, type TLessonMeta, type TQuestion, type TUnit, unitSchema } from "../model/schema";
import { answerKeyOf, type TAnswerKey } from "../model/score";
import type { TLessonLink, TQuestionSet, TUnitSummary } from "../model/types";
import courseJson from "./saa-c03/course.json";

/**
 * The SAA-C03 course, bundled when the app is built (import.meta.glob: no file is read while it
 * runs) and checked against the schemas. A mistake throws, with the file it's in, so the build fails.
 */

const examFiles = import.meta.glob<unknown>("./saa-c03/exams/*.json", { eager: true, import: "default" });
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

/** How many questions of each domain a practice exam has: the exam's length split by the weights (largest remainder). */
export function domainQuota(course: TCourse): Record<number, number> {
  const total = course.exam.questions;
  const exact = course.domains.map((d) => ({ domain: d.number, value: (total * d.weight) / 100 }));
  const quota = Object.fromEntries(exact.map((e) => [e.domain, Math.floor(e.value)]));
  let left = total - Object.values(quota).reduce((n, v) => n + v, 0);
  for (const e of [...exact].sort((a, b) => (b.value % 1) - (a.value % 1))) {
    if (left <= 0) break;
    quota[e.domain] = (quota[e.domain] ?? 0) + 1;
    left -= 1;
  }
  return quota;
}

function loadExams(course: TCourse, units: TLoadedUnit[], questionIds: Set<string>): TExam[] {
  const quota = domainQuota(course);
  const exams: TExam[] = [];
  for (const [file, json] of Object.entries(examFiles)) {
    const exam = parsed(file, examSchema.safeParse(json));
    if (file !== `./saa-c03/exams/${exam.id}.json`) fail(file, `the file should be named ${exam.id}.json`);
    const prefix = `q-p${exam.id.split("-")[1]}-`;
    for (const q of exam.questions) {
      if (!q.id.startsWith(prefix)) fail(file, `question ${q.id} should start with ${prefix}`);
      if (questionIds.has(q.id)) fail(file, `question ${q.id} is used twice`);
      questionIds.add(q.id);
      if (q.lesson) {
        const [unitSlug, lessonId] = q.lesson.split("/");
        const unit = units.find((u) => u.slug === unitSlug);
        if (!unit?.bodies.has(lessonId ?? "")) fail(file, `question ${q.id} points to lesson ${q.lesson}, which isn't written`);
      }
    }
    if (exam.questions.length !== course.exam.questions) fail(file, `it has ${exam.questions.length} questions; the exam has ${course.exam.questions}`);
    for (const [domain, want] of Object.entries(quota)) {
      const have = exam.questions.filter((q) => q.domain === Number(domain)).length;
      if (have !== want) fail(file, `domain ${domain} has ${have} questions; the exam's weights give it ${want}`);
    }
    exams.push(exam);
  }
  return exams.sort((a, b) => a.id.localeCompare(b.id));
}

/** Once every unit is written, every in-scope service must be in some lesson's services. */
function checkCoverage(course: TCourse, units: TLoadedUnit[]) {
  if (!course.outline.every((o) => units.some((u) => u.number === o.number))) return;
  const listed = new Set(units.flatMap((u) => u.lessons.flatMap((l) => l.services)));
  const missing = course.inScope.services.filter((s) => ![s.name, ...s.aka].some((n) => listed.has(n)));
  if (missing.length) fail("course.json", `in-scope services no lesson lists (checked ${course.inScope.checkedOn}): ${missing.map((s) => s.name).join(", ")}`);
}

function load(): { course: TCourse; units: TLoadedUnit[]; labs: TLab[]; exams: TExam[] } {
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
  checkCoverage(course, units);
  return { course, units, labs: loadLabs(course), exams: loadExams(course, units, questionIds) };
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

function unitQuiz(unit: TLoadedUnit): TQuestionSet {
  return {
    id: unitQuizSet(unit.slug),
    kind: "quiz",
    title: `${unitLabel(unit)}: quiz`,
    crumb: "Quiz",
    minutes: null,
    backHref: unitHref(unit.slug),
    backLabel: unitLabel(unit),
    retryHref: quizHref(unit.slug),
    questions: unit.questions,
    lessons: Object.fromEntries(unit.lessons.map((l) => [l.id, lessonLink(unit, l)])),
    domains: DOMAIN_NAMES,
  };
}

function practiceExam(exam: TExam): TQuestionSet {
  const lessons: Record<string, TLessonLink> = {};
  for (const q of exam.questions) {
    const [unitSlug, lessonId] = (q.lesson ?? "").split("/");
    const unit = CONTENT.units.find((u) => u.slug === unitSlug);
    const lesson = unit?.lessons.find((l) => l.id === lessonId);
    if (unit && lesson && q.lesson) lessons[q.lesson] = lessonLink(unit, lesson);
  }
  return {
    id: examSet(exam.id),
    kind: "exam",
    title: exam.title,
    crumb: exam.title,
    minutes: COURSE.exam.minutes,
    backHref: EXAMS_HREF,
    backLabel: "Practice exams",
    retryHref: examHref(exam.id),
    questions: exam.questions,
    lessons,
    domains: DOMAIN_NAMES,
  };
}

/** Every unit quiz and practice exam, in course order. */
function baseSets(): TQuestionSet[] {
  return [...CONTENT.units.filter((u) => u.questions.length).map(unitQuiz), ...CONTENT.exams.map(practiceExam)];
}

/** A question set by its ID (`unit-<slug>`, `exam-<id>`, `missed-<set>`); null when there's none. */
export function questionSet(id: string): TQuestionSet | null {
  if (id.startsWith("missed-")) {
    const base = questionSet(id.slice("missed-".length));
    if (!base || base.kind === "missed") return null;
    return { ...base, id, kind: "missed", title: `${base.title}: missed questions`, crumb: "Missed questions", minutes: null, backHref: MISSED_HREF, backLabel: "Missed questions", retryHref: missedHref(base.id) };
  }
  return baseSets().find((s) => s.id === id) ?? null;
}

/** Every unit quiz's and practice exam's ID, for the missed-question pages. */
export const baseSetIds = (): string[] => baseSets().map((s) => s.id);

/** Every written question's domain and correct options, by ID: quizzes and practice exams. */
export function answerKey(): TAnswerKey {
  return answerKeyOf([...CONTENT.units.flatMap((u) => u.questions), ...CONTENT.exams.flatMap((e) => e.questions)]);
}

/** Every question set's ID and title (missed-question sets too), for the lists of attempts. */
export function questionSetTitles(): Record<string, string> {
  return Object.fromEntries(baseSets().flatMap((s) => [[s.id, s.title], [missedSet(s.id), `${s.title}: missed questions`]]));
}

/** What the missed-question page lists: each set with its question IDs. */
export type TSetIndex = { id: string; title: string; questions: string[] };

export const setIndex = (): TSetIndex[] => baseSets().map((s) => ({ id: s.id, title: s.title, questions: s.questions.map((q) => q.id) }));

/** The practice exams, as the exams page lists them. */
export type TExamSummary = { id: string; set: string; title: string; questions: number; minutes: number };

export const examSummaries = (): TExamSummary[] =>
  CONTENT.exams.map((e) => ({ id: e.id, set: examSet(e.id), title: e.title, questions: e.questions.length, minutes: COURSE.exam.minutes }));

export const examById = (id: string): TExam | null => CONTENT.exams.find((e) => e.id === id) ?? null;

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
