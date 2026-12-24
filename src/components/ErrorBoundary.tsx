import React, { Component, ErrorInfo, ReactNode } from 'react';
import { buttonClass } from './ui/Button';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  declare props: Readonly<Props>;
  public state: State = {
    hasError: false,
    error: null
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error caught by ErrorBoundary:", error, errorInfo);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      const offline = this.state.error?.name === 'PageLoadError';
      return (
        <div className="flex min-h-app items-center justify-center p-4">
          <div role="alert" className="w-full max-w-md space-y-4 rounded-card border border-line bg-paper p-6 sm:p-8">
            <h1 className="text-2xl font-extrabold tracking-tight">{offline ? 'Sahifa yuklanmadi' : 'Sahifada xato yuz berdi'}</h1>
            <p className="text-ink-2">
              {offline ? "Internet ulanishini tekshirib, qayta yuklang." : "Sahifani yangilab ko'ring. Takrorlansa, bosh sahifaga qayting."}
            </p>
            {!offline && this.state.error?.message && (
              <div className="overflow-x-auto rounded-xl bg-desk p-3 font-mono text-sm text-ink-3">{this.state.error.message}</div>
            )}
            <div className="flex flex-wrap gap-3 pt-2">
              <button type="button" onClick={this.handleReload} className={buttonClass('primary', 'md', 'flex-1')}>Qayta yuklash</button>
              <button type="button" onClick={this.handleGoHome} className={buttonClass('outline', 'md')}>Bosh sahifa</button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

