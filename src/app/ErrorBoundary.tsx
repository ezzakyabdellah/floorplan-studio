import { Component, type ErrorInfo, type ReactNode } from "react";
import { Panel } from "../shared/ui/Panel";
import { Button } from "../shared/ui/Button";

type State = { error: Error | null };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("UI error", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Panel className="max-w-lg space-y-3">
          <h1 className="text-lg font-semibold">Something went wrong</h1>
          <p className="text-sm text-slate-400">{error.message}</p>
          <Button onClick={() => this.setState({ error: null })}>Try again</Button>
        </Panel>
      </div>
    );
  }
}
