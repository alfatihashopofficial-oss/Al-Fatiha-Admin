import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';
import {
  hasSplitViteReactDepVersions,
  isReactDispatcherMismatchError,
  trySingleCooldownReload,
} from '../../utils/lazyWithRetry';

interface RouteErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  onNavigateHome?: () => void;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  public state: RouteErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'পৃষ্ঠাটি লোড করা যায়নি।',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    if (
      isReactDispatcherMismatchError(error) &&
      hasSplitViteReactDepVersions() &&
      trySingleCooldownReload('route-react-mismatch')
    ) {
      return;
    }
    console.error('[RouteErrorBoundary] Route render/import error:', error, info);
  }

  public componentDidUpdate(prevProps: RouteErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleGoHome = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onNavigateHome) {
      this.props.onNavigateHome();
    } else if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="max-w-lg mx-auto my-12 px-4">
        <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-600">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900">
              পৃষ্ঠাটি লোড করতে সাময়িক সমস্যা হয়েছে
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              সার্ভার আপডেট বা নেটওয়ার্ক সংযোগের কারণে মডিউল লোড হতে পারেনি। অনুগ্রহ করে রিলোড করে আবার চেষ্টা করুন।
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              পুনরায় লোড করুন
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              হোমপেজে ফিরে যান
            </button>
          </div>
        </div>
      </div>
    );
  }
}
