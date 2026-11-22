import React from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';
import { clearDynamicImportReloadFlag, isDynamicImportError } from '../../utils/lazyWithRetry';

interface ModuleErrorBoundaryProps {
  moduleName: string;
  resetKey?: string;
  onReturnHome?: () => void;
  children: React.ReactNode;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  showDetails: boolean;
}

type TypedComponentClass = {
  new (props: ModuleErrorBoundaryProps): {
    props: ModuleErrorBoundaryProps;
    state: ModuleErrorBoundaryState;
    setState: (
      updater:
        | Partial<ModuleErrorBoundaryState>
        | ((prev: ModuleErrorBoundaryState) => Partial<ModuleErrorBoundaryState>)
    ) => void;
    render(): React.ReactNode;
  };
};

const BaseComponent = React.Component as unknown as TypedComponentClass;

export class ModuleErrorBoundary extends BaseComponent {
  constructor(props: ModuleErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      showDetails: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ModuleErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error in this module.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[ModuleErrorBoundary:${this.props.moduleName}]`, error, info.componentStack);
  }

  componentDidUpdate(prevProps: ModuleErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.handleReset();
    }
  }

  handleReset = (): void => {
    if (isDynamicImportError(this.state.errorMessage) && typeof window !== 'undefined') {
      clearDynamicImportReloadFlag();
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, errorMessage: '', showDetails: false });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="max-w-xl mx-auto my-12 p-6 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl shadow-sm space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 rounded-xl shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {this.props.moduleName} encountered a runtime error
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Your terminal session and navigation remain safe. You can reload this module or return to the dashboard.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={this.handleReset}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reload Module</span>
          </button>

          {this.props.onReturnHome && (
            <button
              type="button"
              onClick={() => {
                this.handleReset();
                this.props.onReturnHome?.();
              }}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Return to Dashboard</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => this.setState((prev) => ({ ...prev, showDetails: !prev.showDetails }))}
            className="ml-auto text-[11px] font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 underline cursor-pointer"
          >
            {this.state.showDetails ? 'Hide details' : 'View error details'}
          </button>
        </div>

        {this.state.showDetails && (
          <pre className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-[11px] font-mono text-rose-700 dark:text-rose-300 overflow-x-auto whitespace-pre-wrap">
            {this.state.errorMessage}
          </pre>
        )}
      </div>
    );
  }
}
