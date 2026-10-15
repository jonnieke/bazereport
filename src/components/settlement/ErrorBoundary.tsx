import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Copy, Check } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  copied: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Unhandled reconciliation error:', error, errorInfo);
    this.setState({ errorInfo });
  }

  copyReport = async () => {
    const { error, errorInfo } = this.state;
    const report = [
      `Baze Reconciliation Error Report`,
      `Time: ${new Date().toISOString()}`,
      `URL: ${window.location.href}`,
      `User Agent: ${navigator.userAgent}`,
      `Error: ${error?.name}: ${error?.message}`,
      `Stack: ${error?.stack ?? 'No stack trace'}`,
      `Component Stack: ${errorInfo?.componentStack ?? 'No component stack'}`,
    ].join('\n\n');

    try {
      await navigator.clipboard.writeText(report);
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2500);
    } catch {
      // Fallback if clipboard API is restricted
      console.warn('Clipboard write failed.');
    }
  };

  render() {
    if (this.state.hasError) {
      const { error } = this.state;
      return (
        <div className="loading-screen" role="alert" style={{ minHeight: '80vh', padding: '24px' }}>
          <div className="panel" style={{ maxWidth: '640px', width: '100%', padding: '32px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '16px' }}>
              <div
                style={{
                  background: '#fff0ed',
                  color: '#a14d3f',
                  padding: '12px',
                  borderRadius: '10px',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <AlertTriangle size={28} />
              </div>
              <div>
                <h1 style={{ fontSize: '20px', fontWeight: 650, color: '#23332f', margin: 0 }}>
                  {this.props.fallbackTitle ?? 'Reconciliation workspace encountered an error'}
                </h1>
                <p style={{ fontSize: '12px', color: '#687a6d', marginTop: '4px' }}>
                  An unexpected error occurred while rendering this view. Your saved data is intact.
                </p>
              </div>
            </div>

            <div
              style={{
                background: '#f4f6f5',
                border: '1px solid #dce4dd',
                borderRadius: '8px',
                padding: '14px 16px',
                margin: '20px 0',
                fontSize: '11px',
                fontFamily: 'monospace',
                color: '#843126',
                overflowX: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {error?.message || 'Unknown runtime error'}
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '24px' }}>
              <button
                type="button"
                className="button primary"
                onClick={() => window.location.reload()}
              >
                <RefreshCw size={14} />
                <span>Reload workspace</span>
              </button>

              <button
                type="button"
                className="button secondary"
                onClick={this.copyReport}
              >
                {this.state.copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{this.state.copied ? 'Report copied!' : 'Copy error details'}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
