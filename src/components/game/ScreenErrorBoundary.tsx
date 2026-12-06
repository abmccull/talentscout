"use client";

import { Component, type ReactNode, type ErrorInfo } from "react";
import { reportRendererError as captureException } from "@/lib/reportRendererError";

interface Props {
  children: ReactNode;
  onRecover: () => void;
}

interface State {
  hasError: boolean;
}

export class ScreenErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    captureException(error);
    console.error("ScreenErrorBoundary caught:", error, info.componentStack);
  }

  private handleRecover = () => {
    this.setState({ hasError: false });
    this.props.onRecover();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0a0a0a] px-6 text-center">
          <h2 className="text-xl font-bold text-white">
            Something went wrong on this screen
          </h2>
          <p className="max-w-md text-sm text-zinc-400">
            Return to the dashboard to try again. If you reload, open your last
            successful save. Changes since that save may be lost.
          </p>
          <button type="button" onClick={this.handleRecover}
            className="min-h-11 rounded bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] hover:bg-[var(--primary)]/90">
            Return to Dashboard
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
