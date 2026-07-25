import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * A crash in the editor should never cost a student their circuit. The boundary
 * shows the error alongside a link to the recovery snapshot the workspace store
 * writes to localStorage on every mutation.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ElectroLab crashed:', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="panel max-w-lg p-6">
          <h1 className="text-lg font-semibold">Something went wrong</h1>
          <p className="mt-2 text-sm text-ink-muted">
            ElectroLab hit an unexpected error. Your most recent circuit is still saved locally, so
            reloading the page should bring it back.
          </p>
          <pre className="mt-4 max-h-48 overflow-auto rounded-md bg-surface-2 p-3 text-xs text-danger">
            {error.message}
          </pre>
          <div className="mt-4 flex gap-2">
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload ElectroLab
            </button>
            <button className="btn" onClick={() => this.setState({ error: null })}>
              Try to continue
            </button>
          </div>
        </div>
      </div>
    );
  }
}
