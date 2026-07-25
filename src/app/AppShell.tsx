import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { Logo } from '@ui/Logo';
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
    </div>
  );
}
