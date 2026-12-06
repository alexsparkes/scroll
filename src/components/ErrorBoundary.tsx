import { Component, type ErrorInfo, type ReactNode } from "react";
import i18n from "../i18n";

interface State {
  failed: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Screen crashed:", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page page-narrow grid min-h-[70dvh] content-center gap-4">
        <h1 className="page-title">{i18n.t("error.title")}</h1>
        <p className="max-w-[44ch] text-muted">{i18n.t("error.body")}</p>
        <div>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            {i18n.t("error.retry")}
          </button>
        </div>
      </div>
    );
  }
}
