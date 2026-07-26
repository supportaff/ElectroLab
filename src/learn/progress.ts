import { create } from 'zustand';

const STORAGE_KEY = 'electrolab:progress';

interface StoredProgress {
  completedLessons: string[];
  completedTasks: string[];
  answeredQuestions: Record<string, number>;
}

function read(): StoredProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { completedLessons: [], completedTasks: [], answeredQuestions: {} };
    const parsed = JSON.parse(raw) as Partial<StoredProgress>;
    return {
      completedLessons: parsed.completedLessons ?? [],
      completedTasks: parsed.completedTasks ?? [],
      answeredQuestions: parsed.answeredQuestions ?? {},
    };
  } catch {
    // Corrupt or unavailable storage should never stop someone learning.
    return { completedLessons: [], completedTasks: [], answeredQuestions: {} };
  }
}

interface ProgressState extends StoredProgress {
  completeLesson: (id: string) => void;
  completeTask: (id: string) => void;
  recordAnswer: (questionId: string, optionIndex: number) => void;
  reset: () => void;
  isLessonComplete: (id: string) => boolean;
  isTaskComplete: (id: string) => boolean;
}

export const useProgress = create<ProgressState>((set, get) => {
  const persist = (next: StoredProgress) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* Private browsing — progress simply won't survive a reload. */
    }
  };

  const initial = read();

  return {
    ...initial,

    completeLesson: (id) =>
      set((state) => {
        if (state.completedLessons.includes(id)) return {};
        const completedLessons = [...state.completedLessons, id];
        persist({ ...state, completedLessons });
        return { completedLessons };
      }),

    completeTask: (id) =>
      set((state) => {
        if (state.completedTasks.includes(id)) return {};
        const completedTasks = [...state.completedTasks, id];
        persist({ ...state, completedTasks });
        return { completedTasks };
      }),

    recordAnswer: (questionId, optionIndex) =>
      set((state) => {
        const answeredQuestions = { ...state.answeredQuestions, [questionId]: optionIndex };
        persist({ ...state, answeredQuestions });
        return { answeredQuestions };
      }),

    reset: () => {
      const empty: StoredProgress = {
        completedLessons: [],
        completedTasks: [],
        answeredQuestions: {},
      };
      persist(empty);
      set(empty);
    },

    isLessonComplete: (id) => get().completedLessons.includes(id),
    isTaskComplete: (id) => get().completedTasks.includes(id),
  };
});
