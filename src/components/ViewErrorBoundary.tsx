import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reportCaughtError } from "@/lib/errorReports";
import { useTranslations } from "@/lib/i18n";
import { retryFailedLoads } from "@/lib/lazyRetry";

/** A view that fails again this soon after being drawn anew shows its notice. */
const SECOND_FAILURE_MS = 60_000;

interface Props {
  /** Which view it is, for the log and the error report. */
  view: string;
  /** What the view shows: once it changes, a failed view is drawn again. */
  resetKey: string;
  fallback: (error: Error, retry: () => void) => ReactNode;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** One view that fails to render leaves the chat and the other views alone, instead of the whole
 *  app's error screen (main.tsx) taking them down with it. The first failure only draws the view
 *  anew, which is enough for one that came from a passing state. */
export class ViewErrorBoundary extends Component<Props, State> {
  state: State = { error: null };
  private drawnAnewAt = -Infinity;

  static getDerivedStateFromError(error: unknown): State {
    // Anything can be thrown, also what reads as "no error".
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(`[Nyxs] the ${this.props.view} view failed:`, error, info.componentStack);
    reportCaughtError(error, { view: this.props.view, componentStack: info.componentStack });
    if (Date.now() - this.drawnAnewAt > SECOND_FAILURE_MS) this.retry();
  }

  componentDidUpdate(prev: Props, prevState: State) {
    // Only one that was already failing: the render that brought the new key may be what failed.
    if (prevState.error && this.state.error && prev.resetKey !== this.props.resetKey) this.retry();
  }

  private retry = () => {
    this.drawnAnewAt = Date.now();
    retryFailedLoads();
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    return error ? this.props.fallback(error, this.retry) : this.props.children;
  }
}

/** What a failed view's place shows, under the panel's header. */
export function ViewFailure({ error, onRetry, onClose }: { error: Error; onRetry: () => void; onClose: () => void }) {
  const t = useTranslations().views;
  return (
    <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
      <AlertTriangle className="h-6 w-6 shrink-0 text-amber-500" aria-hidden />
      <p className="text-[13.5px] font-medium text-text-100">{t.viewFailed}</p>
      <p className="max-w-sm text-[12.5px] leading-relaxed text-text-300">{t.viewFailedDesc}</p>
      {error.message && <p className="line-clamp-3 max-w-sm select-text break-words font-mono text-[11px] text-text-400">{error.message}</p>}
      <div className="mt-1 flex gap-2">
        <Button variant="primary" onClick={onRetry}>{t.viewRetry}</Button>
        <Button variant="secondary" onClick={onClose}>{t.close}</Button>
      </div>
    </div>
  );
}
