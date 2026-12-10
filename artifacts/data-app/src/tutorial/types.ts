import type { ModuleKey } from "@workspace/db/permissions";

/** Every sentence a learner reads exists in both languages. */
export type Lang = "en" | "ms";
export type Text = { en: string; ms: string };

/** A request the sandbox received, handed to the step that is waiting for it. */
export interface SandboxRequest {
  method: string;
  /** Path without the query string, e.g. "/api/contracts/900001". */
  path: string;
  query: URLSearchParams;
  body: Record<string, unknown> | null;
}

/** Memory a lesson keeps between its own steps (e.g. the id of the SRF the learner created). */
export type LessonMemory = Record<string, unknown>;

export type StepCheck =
  /** Reading only: the learner presses Next. */
  | { kind: "next" }
  /** Passes once the current page matches. */
  | { kind: "route"; path: RegExp }
  /** Passes once the predicate holds; polled while the step is open. */
  | { kind: "dom"; test: (memory: LessonMemory) => boolean }
  /**
   * Passes when the screen sends a matching request to the (fake) server.
   * `validate` returns the mistakes it found; an empty list passes. A failed
   * check is answered with an error, so the screen behaves exactly as it does
   * when the real server refuses a save, and counts as one wrong attempt.
   */
  | {
      kind: "request";
      method: string;
      path: RegExp;
      validate?: (req: SandboxRequest, memory: LessonMemory) => Text[];
      /** Runs after the fake server answered, to remember ids for later steps. */
      onPass?: (
        req: SandboxRequest,
        response: unknown,
        memory: LessonMemory,
      ) => void;
    };

/**
 * The control a step points at: a CSS selector, or a selector plus the text
 * the element must contain (for buttons and tabs that carry no stable id).
 */
export type TargetSpec =
  | string
  | { selector: string; text: string }
  /** Alternatives, first one on screen wins (e.g. a link, or its closed group). */
  | (string | { selector: string; text: string })[];

export interface LessonStep {
  id: string;
  title: Text;
  body: Text;
  check: StepCheck;
  /** CSS selector of the control to highlight. */
  target?: TargetSpec | ((memory: LessonMemory) => TargetSpec);
  /** Where the step happens, so the card can offer "Take me there". */
  page?: string | ((memory: LessonMemory) => string);
  hint?: Text;
  /** Shown after three wrong attempts. */
  answer?: Text;
}

export interface Lesson {
  id: string;
  module: ModuleKey | "basics";
  title: Text;
  summary: Text;
  minutes: number;
  /** Page the lesson opens on. */
  startPath: string;
  steps: LessonStep[];
}

/** A lesson that is planned but not built yet, listed so learners see what is coming. */
export interface PlannedLesson {
  id: string;
  module: ModuleKey | "basics";
  title: Text;
  phase: number;
}
