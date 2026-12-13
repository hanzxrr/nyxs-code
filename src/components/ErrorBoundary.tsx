import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportCaughtError } from "@/lib/errorReports";
import { getLanguage, getTranslations, type Translations } from "@/lib/i18n";
import { reloadApp } from "@/lib/reloadCause";

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
  info: ErrorInfo | null;
}

type Texts = Translations["errorScreen"];

/** Here and not only in the locales: what failed may be reading them. */
const ENGLISH: Texts = {
  title: "Something broke in the UI",
  description: "The interface hit a render error. Reload to recover; the details below help diagnose it.",
  reload: "Reload app",
  tryToContinue: "Try to continue",
};

function texts(): Texts {
  try {
    return { ...ENGLISH, ...getTranslations(getLanguage()).errorScreen };
  } catch {
    return ENGLISH;
  }
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Nyxs] UI crashed:", error, info.componentStack);
    reportCaughtError(error, { componentStack: info.componentStack });
    this.setState({ info });
  }

  render() {
    const { error, info } = this.state;
    if (!error) return this.props.children;
    const t = texts();
    return (
      <div className="fixed inset-0 z-[999] flex items-center justify-center bg-bg-0 p-6 overflow-auto">
        <div className="w-full max-w-2xl rounded-[8px] border border-red-500/30 bg-bg-100 p-6 shadow-2xl">
          <h1 className="text-lg font-semibold text-red-400">{t.title}</h1>
          <p className="mt-1 text-[13px] text-text-400">
            {t.description}
          </p>
          <pre className="mt-3 max-h-48 overflow-auto rounded-md border border-bg-300 bg-bg-200 p-3 text-[12px] font-mono text-red-300 whitespace-pre-wrap break-words">
            {error.message}
            {"\n\n"}
            {error.stack}
          </pre>
          {info?.componentStack && (
            <pre className="mt-2 max-h-40 overflow-auto rounded-md border border-bg-300 bg-bg-200 p-3 text-[11px] font-mono text-text-400 whitespace-pre-wrap break-words">
              {info.componentStack}
            </pre>
          )}
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => reloadApp("error screen")}
              className="rounded-md bg-accent px-3.5 py-2 text-[13px] font-medium text-bg-0 hover:bg-accent-hover"
            >
              {t.reload}
            </button>
            <button
              type="button"
              onClick={() => this.setState({ error: null, info: null })}
              className="rounded-md border border-bg-300 px-3.5 py-2 text-[13px] font-medium text-text-200 hover:bg-bg-200"
            >
              {t.tryToContinue}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
