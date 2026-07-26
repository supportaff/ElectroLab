import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { Logo } from '@ui/Logo';
import { ShortcutsDialog } from '@ui/ShortcutsDialog';
import { ThemeToggle } from '@ui/ThemeToggle';
import { LabPage } from '@/pages/LabPage';
import { LearnPage } from '@/pages/LearnPage';
import { LessonPage } from '@/pages/LessonPage';
import { ExamplesPage } from '@/pages/ExamplesPage';

const NAV = [
  { to: '/lab', label: 'Lab' },
  { to: '/learn', label: 'Learn' },
  { to: '/examples', label: 'Examples' },
];

export function AppShell() {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // `?` opens the shortcut reference, as it does in most editors.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.key === '?') setShortcutsOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex h-full flex-col bg-surface-0">
      <header className="flex h-12 shrink-0 items-center gap-4 border-b border-line bg-surface-1 px-3">
        <NavLink to="/lab" className="flex items-center gap-2" aria-label="ElectroLab home">
          <Logo className="h-6 w-6" />
          <span className="text-sm font-semibold tracking-tight">
            Electro<span className="text-accent">Lab</span>
          </span>
        </NavLink>

        <nav className="flex items-center gap-0.5" aria-label="Main">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `rounded-md px-2.5 py-1 text-sm transition-colors ${
                  isActive
                    ? 'bg-surface-3 font-medium text-ink'
                    : 'text-ink-muted hover:bg-surface-2 hover:text-ink'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <button
            className="btn btn-ghost btn-icon"
            onClick={() => setShortcutsOpen(true)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            >
              <rect x="2" y="6" width="20" height="12" rx="2" />
              <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" strokeLinecap="round" />
            </svg>
          </button>
          <ThemeToggle />
        </div>
      </header>

      <main className="min-h-0 flex-1">
        <Routes>
          <Route index element={<Navigate to="/lab" replace />} />
          <Route path="lab" element={<LabPage />} />
          <Route path="learn" element={<LearnPage />} />
          <Route path="learn/:lessonId" element={<LessonPage />} />
          <Route path="examples" element={<ExamplesPage />} />
          <Route path="*" element={<Navigate to="/lab" replace />} />
        </Routes>
      </main>

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
