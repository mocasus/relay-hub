import { Component, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: unknown;
  onRetry?: () => void;
  fallback?: (reset: () => void) => ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error): void {
    console.error('ErrorBoundary caught a render error:', error);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  handleRetry = (): void => {
    this.setState({ error: null });
    this.props.onRetry?.();
  };

  render(): ReactNode {
    if (this.state.error) {
      if (this.props.fallback) return this.props.fallback(this.handleRetry);
      return (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
          <p className="text-xs font-medium text-[var(--fg-primary)]">Rekomendasi gagal dimuat</p>
          <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
            Terjadi kesalahan saat menampilkan hasil pencarian. Coba lagi dengan kata kunci lain.
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="btn-secondary mt-2 !min-h-7 !px-2.5 !text-xs"
          >
            Coba lagi
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
