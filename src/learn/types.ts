import type { Schematic } from '@/schematic/types';
import type { DcPayload } from '@/simulation/protocol';

export type Difficulty = 'beginner' | 'intermediate' | 'advanced';

/** A block of lesson content. */
export type LessonBlock =
  | { kind: 'prose'; text: string }
  | { kind: 'heading'; text: string }
  | { kind: 'formula'; expression: string; caption?: string }
  | { kind: 'list'; items: string[]; ordered?: boolean }
  | { kind: 'callout'; tone: 'note' | 'warning' | 'insight'; title?: string; text: string }
  /** Loads a circuit into the lab and asks the student to look at it. */
  | { kind: 'demo'; circuit: Schematic; caption?: string }
  /** Asks the student to build or modify something, then checks their work. */
  | { kind: 'task'; task: LessonTask }
  | { kind: 'quiz'; question: QuizQuestion };

export interface LessonTask {
  id: string;
  instruction: string;
  /** Optional starting point loaded into the lab. */
  starter?: Schematic;
  hint?: string;
  /** Checks run against the student's circuit and its simulation result. */
  checks: TaskCheck[];
}

/**
 * One condition a student's circuit must satisfy.
 *
 * Checks describe intent rather than a specific arrangement of components, so
 * that any correct answer passes. A task asking for a 5 V output should accept
 * every divider ratio that produces 5 V, not just the one the author had in mind.
 */
export type TaskCheck =
  | { kind: 'hasComponent'; componentKind: string; count?: number; label: string }
  | { kind: 'nodeVoltage'; net?: string; expected: number; tolerance: number; label: string }
  /** Any node in the circuit sits at the expected voltage. */
  | { kind: 'anyNodeVoltage'; expected: number; tolerance: number; label: string }
  | { kind: 'componentCurrent'; ref: string; expected: number; tolerance: number; label: string }
  | { kind: 'anyCurrent'; expected: number; tolerance: number; label: string }
  | { kind: 'power'; maximum: number; label: string }
  | { kind: 'noErrors'; label: string }
  | { kind: 'solves'; label: string };

export interface QuizQuestion {
  id: string;
  prompt: string;
  options: QuizOption[];
  /** Shown after answering, whichever option was chosen. */
  explanation: string;
}

export interface QuizOption {
  text: string;
  correct: boolean;
  /** Shown when this option is picked — the most valuable part of a quiz. */
  feedback?: string;
}

export interface Lesson {
  id: string;
  title: string;
  /** One-line summary for the lesson index. */
  summary: string;
  difficulty: Difficulty;
  /** Rough completion time in minutes. */
  minutes: number;
  /** Lesson ids that should be done first. */
  prerequisites: string[];
  /** Concept tags, matching those the explanation engine emits. */
  concepts: string[];
  blocks: LessonBlock[];
}

export interface CheckResult {
  passed: boolean;
  label: string;
  /** Why it failed, phrased as guidance. */
  detail?: string;
}

export interface TaskEvaluation {
  passed: boolean;
  results: CheckResult[];
}

export interface EvaluationInput {
  schematic: Schematic;
  dc: DcPayload | null;
  /** Number of blocking errors from the rule checker. */
  errorCount: number;
  solved: boolean;
}
