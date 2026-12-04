import { z } from "zod";

/**
 * The course's content format (pdm/epic18_architecture_course). Content lives in
 * features/course/content/ and is parsed with these schemas when the app is built, so a
 * mistake in a lesson or a question fails the build instead of showing up for a learner.
 */

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "lowercase words joined by -");
const day = z.iso.date();
/** An exam task statement, such as "2.1". */
const task = z.string().regex(/^[1-4]\.[1-5]$/u, "a task statement such as 2.1");
const link = z.url({ protocol: /^https$/u });

/** Words a unit can't be called: they are pages of their own under /course. */
const RESERVED_UNITS = ["results", "exam", "practical", "labs"];
/** Words a lesson can't be called: they are pages of their own under /course/<unit>. */
const RESERVED_LESSONS = ["quiz", "lab"];

export const optionSchema = z.object({
  text: z.string().min(1),
  correct: z.boolean(),
  /** Why it's right or wrong: every option has one, the wrong ones most of all. */
  why: z.string().min(1),
});

export const questionSchema = z
  .object({
    id: z.string().regex(/^q-\d{2}-\d{2,3}$/u, "q-<unit>-<number>"),
    domain: z.number().int().min(1).max(4),
    task,
    services: z.array(z.string().min(1)).min(1),
    /** The lesson (in the same unit) to read when this question is missed. */
    lesson: slug.optional(),
    type: z.enum(["single", "multi"]),
    /** For "multi": how many to select, as the exam says "Select TWO". */
    pick: z.number().int().min(2).max(3).optional(),
    stem: z.string().min(1),
    /** What the question is really about, in one or two sentences. */
    explanation: z.string().min(1),
    options: z.array(optionSchema).min(3).max(6),
    refs: z.array(link).min(1),
    checkedOn: day,
  })
  .superRefine((q, ctx) => {
    const right = q.options.filter((o) => o.correct).length;
    if (q.type === "single" && (right !== 1 || q.pick !== undefined)) ctx.addIssue({ code: "custom", message: "a single-answer question has exactly one correct option and no pick" });
    if (q.type === "multi" && q.pick !== right) ctx.addIssue({ code: "custom", message: `pick is ${q.pick ?? "missing"} but ${right} options are correct` });
    if (new Set(q.options.map((o) => o.text)).size !== q.options.length) ctx.addIssue({ code: "custom", message: "two options have the same text" });
  });

export const quizSchema = z.array(questionSchema).min(1);

export const lessonMetaSchema = z.object({
  id: slug.refine((s) => !RESERVED_LESSONS.includes(s), "this name is a page of its own"),
  title: z.string().min(1),
  /** About how long it takes to read, in minutes. */
  minutes: z.number().int().min(1).max(60),
  tasks: z.array(task),
  services: z.array(z.string().min(1)),
  refs: z.array(link).min(1),
  checkedOn: day,
});

export const unitSchema = z.object({
  number: z.number().int().min(0).max(99),
  slug: slug.refine((s) => !RESERVED_UNITS.includes(s), "this name is a page of its own"),
  title: z.string().min(1),
  summary: z.string().min(1),
  tasks: z.array(task),
  lessons: z.array(lessonMetaSchema).min(1),
});

export const courseSchema = z.object({
  id: slug,
  title: z.string().min(1),
  exam: z.object({
    code: z.string().min(1),
    name: z.string().min(1),
    questions: z.number().int().positive(),
    minutes: z.number().int().positive(),
    guide: link,
  }),
  domains: z
    .array(
      z.object({
        number: z.number().int().min(1).max(4),
        name: z.string().min(1),
        /** Percent of the scored questions. */
        weight: z.number().int().min(1).max(100),
        tasks: z.array(z.object({ id: task, name: z.string().min(1) })).min(1),
      }),
    )
    .length(4),
  /** Every unit in order, written or not: a written unit has a folder units/<NN>-<slug>/. */
  outline: z.array(z.object({ number: z.number().int().min(0).max(99), slug, title: z.string().min(1), tasks: z.array(task) })).min(1),
  checkedOn: day,
});

export type TOption = z.infer<typeof optionSchema>;
export type TQuestion = z.infer<typeof questionSchema>;
export type TLessonMeta = z.infer<typeof lessonMetaSchema>;
export type TUnit = z.infer<typeof unitSchema>;
export type TCourse = z.infer<typeof courseSchema>;
