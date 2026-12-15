/**
 * One widget's crash stays in its tile: the rest of the home keeps working. A widget
 * whose own fetch fails throws too, so both kinds of failure look the same.
 */
import { Component } from 'react';
import type { ReactNode } from 'react';
import { Title } from './shell';

type State = { failed: boolean };

export class WidgetBoundary extends Component<{ title: string; children: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[widget]', this.props.title, error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex h-full flex-col gap-3 p-4">
        <Title>{this.props.title}</Title>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <span className="flex items-center gap-2.5 text-[15px] font-bold">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FF9A9A" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5.5M12 16.5h.01" />
            </svg>
            This widget couldn’t load
          </span>
          {/* resetting remounts the widget, which fetches again behind its own skeleton */}
          <button
            type="button"
            onClick={() => this.setState({ failed: false })}
            className="h-7 cursor-pointer rounded-md border border-white/18 px-2.25 text-[12px] font-bold hover:border-white/32 hover:bg-white/6"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }
}
