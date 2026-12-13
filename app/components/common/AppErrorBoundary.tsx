import React from 'react';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  sectionName: string;
  compact?: boolean;
  onReset?: () => void;
  fallbackText?: string;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[${this.props.sectionName}] caught UI error:`, error, info);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('novabuilder:flush-recovery'));
    }
  }

  private _handleRecover = () => {
    try {
      this.props.onReset?.();
    } catch (resetError) {
      console.error(`[${this.props.sectionName}] error during recovery reset:`, resetError);
    }

    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.compact) {
      return (
        <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-100 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-amber-300">
              {this.props.sectionName} failed to render: {this.state.errorMessage}
            </span>
            <button
              type="button"
              onClick={this._handleRecover}
              className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-medium cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
          {this.props.fallbackText && (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-black/40 p-2 text-[11px] text-gray-200">
              {this.props.fallbackText}
            </pre>
          )}
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center justify-center w-full h-full min-h-[220px] p-6 bg-[#0d0a1c] text-white">
        <div className="max-w-md w-full rounded-2xl border border-purple-500/30 bg-[#15112b] p-5 shadow-xl space-y-3">
          <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
            <span className="i-ph:warning-circle-bold text-lg shrink-0" />
            <span>{this.props.sectionName} encountered an error</span>
          </div>
          <p className="text-xs text-gray-300 break-words">
            {this.state.errorMessage}. Your saved projects, active files, and chat history remain safely preserved.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={this._handleRecover}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-purple-600 hover:bg-purple-500 text-white cursor-pointer"
            >
              Recover {this.props.sectionName}
            </button>
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('novabuilder:flush-recovery'));
                window.location.reload();
              }}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-gray-200 cursor-pointer"
            >
              Reload Safely
            </button>
          </div>
        </div>
      </div>
    );
  }
}
