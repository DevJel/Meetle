import { Component, type ErrorInfo, type ReactNode } from 'react';
import { MeetleErrorShieldSvg } from './MeetleIcons.tsx';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error intentionally not printed with stack details to users.
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] px-6 text-center text-[var(--ink)]">
          <MeetleErrorShieldSvg size={64} />
          <h1 className="mt-5 text-2xl font-extrabold tracking-tight">Something went wrong</h1>
          <p className="mt-2 max-w-sm text-sm text-[var(--muted)]">
            An unexpected display issue occurred. Reload the page to continue where you left off.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
          >
            Reload page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
