/**
 * One widget's crash stays in its tile: the rest of the home keeps working. A widget
 * whose own fetch fails throws too, so both kinds of failure look the same.
 */
import { SMALL } from '@/components/controls';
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
        <div className="m-auto flex flex-wrap items-center justify-center gap-x-3.5 gap-y-2.5 text-[16px]">
          <i aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-[#3a2325] font-bold not-italic text-coral-soft">!</i>
          <b>This widget couldn’t load</b>
          {/* resetting remounts the widget, which fetches again behind its own skeleton */}
          <button type="button" onClick={() => this.setState({ failed: false })} className={SMALL}>Try again</button>
        </div>
      </div>
    );
  }
}
