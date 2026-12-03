import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface ErrorBoundaryState {
  error: unknown;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('Unhandled render error', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error === null) return this.props.children;
    const details = this.state.error instanceof Error ? this.state.error.message : String(this.state.error);
    return (
      <div className="flex h-svh items-center justify-center p-8">
        <Card className="w-full max-w-lg rounded-2xl border shadow-xl ring-0">
          <CardContent className="p-6">
            <div className="flex size-11 items-center justify-center rounded-xl border border-destructive/30 bg-destructive/10">
              <AlertTriangle className="size-5 text-destructive" />
            </div>
            <h1 className="mt-4 font-heading text-lg font-semibold tracking-tight">The interface hit an error</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Nothing was written to your save. Reload the window to start from the last successful state.
            </p>
            <pre className="scroll-thin mt-4 max-h-40 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs whitespace-pre-wrap">
              {details}
            </pre>
            <Button className="mt-4" onClick={() => window.location.reload()}>
              <RefreshCw />
              Reload the editor
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }
}
