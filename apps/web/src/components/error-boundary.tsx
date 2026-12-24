import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from './ui/button';

type State = { hasError: boolean };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ui error boundary', error.name, info.componentStack?.slice(0, 200));
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="sheet" role="alert" style={{ padding: '3rem 1.5rem', maxWidth: 560, margin: '0 auto' }}>
          <p className="eyebrow">SOMETHING WENT WRONG</p>
          <h1>Could not render this view<span className="heading-dot">.</span></h1>
          <p className="page-description">Your saved data is safe. Reload this view or return to Accounts.</p>
          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem' }}>
            <Button type="button" onClick={() => this.setState({ hasError: false })}>Try again</Button>
            <Button variant="outline" asChild><Link to="/">Back to Accounts</Link></Button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export function NotFoundPage() {
  return (
    <main className="sheet" style={{ padding: '3rem 1.5rem', maxWidth: 560, margin: '0 auto' }}>
      <p className="eyebrow">404</p>
      <h1>Page not found<span className="heading-dot">.</span></h1>
      <p className="page-description">That Finance page does not exist or may have moved.</p>
      <div style={{ marginTop: '1.25rem' }}>
        <Button asChild><Link to="/">Back to Accounts</Link></Button>
      </div>
    </main>
  );
}
