import { Check } from '@/components/icons';
import { BTN, Header, Pane } from './authUi';
import type { Mode } from './authUi';

type Props = { active: boolean; username: string; go: (m: Mode) => void };

export default function ConfirmedPane({ active, username, go }: Props) {
  return (
    <Pane active={active}>
      <div className="flex w-full flex-col gap-5.5">
        <div
          aria-hidden
          className="flex h-14 w-14 items-center justify-center rounded-full bg-coral text-ink-inverse"
        >
          <Check size={24} />
        </div>

        <Header
          title="You’re all set"
          sub={
            username
              ? <>Your account is confirmed, <strong className="font-semibold text-white">{username}</strong>. Your shelf is empty — for now.</>
              : <>Your account is confirmed. Your shelf is empty — for now.</>
          }
        />

        <button type="button" onClick={() => go('login')} className={BTN}>
          Continue to log in
        </button>
      </div>
    </Pane>
  );
}
