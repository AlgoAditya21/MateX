import React from 'react';
import { Clock3 } from 'lucide-react';
import { clockPresets, matchTimers } from '@/shared/constants';
import type { TimeControl } from '@/shared/types';

type MatchTimerProps = {
  selected: TimeControl;
  active?: TimeControl;
  locked: boolean;
  invited: boolean;
  onSelect: (control: TimeControl) => void;
};

/** Used by the play screen to select the next game's clock or display a live game's preset. */
export function MatchTimer({ selected, active, locked, invited, onSelect }: MatchTimerProps) {
  return <section className="panel timer-panel" aria-labelledby="timer-title">
    <div className="panel-title">
      <span className="panel-icon"><Clock3 size={17} aria-hidden="true" /></span>
      <h2 id="timer-title">Timer</h2>
      {active && <strong>{clockPresets[active].label}</strong>}
    </div>
    {invited && !active && <p className="timer-note">Your friend chooses the timer for this invite.</p>}
    {!active && !invited && <fieldset className="timer-options" disabled={locked} aria-labelledby="timer-title">
      {matchTimers.map((control) => <label key={control} className="timer-option">
        <input type="radio" name="match-timer" value={control} checked={selected === control}
          onChange={() => onSelect(control)} />
        <span><strong>{clockPresets[control].initial / 60_000}</strong><small>min</small></span>
      </label>)}
    </fieldset>}
  </section>;
}
