import React, { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Flag, Shield, UserPlus, X } from 'lucide-react';
import matexMark from '@/assets/matex-mark.svg';
import { arenaApi } from '@/shared/api';
import type { ChallengePolicy, Player, ReportReason, SocialAction, SocialPlayer, SocialState } from '@/shared/types';
import { Dialog } from '@/shared/ui/Dialog';
import { errorMessage } from '@/shared/utils';
import '@/modules/account/AccountCenter.css';

type Props = {
  player: Player | null;
  target: SocialPlayer | null;
  googleEnabled: boolean;
  needsUsername: boolean;
  initialError: string;
  onProfile: (player: Player | null) => void;
  onClose: () => void;
  onGuest: () => void;
};

/** Used by the arena for account sign-in, onboarding, and friends and safety settings. */
export function AccountCenter({ player, target, googleEnabled, needsUsername, initialError, onProfile, onClose, onGuest }: Props) {
  return <Dialog className="account-dialog" label="MateX account" onDismiss={onClose}>
    <button className="modal-close" type="button" aria-label="Close" onClick={onClose}><X size={19} /></button>
    <div className="account-heading">
      <img src={matexMark} alt="" width={36} height={36} />
      <h2>{player?.username ? 'Friends and safety' : 'MateX account'}</h2>
    </div>
    {player?.username ? <SocialSettings player={player} target={target} onProfile={onProfile} /> :
      <AccountForm googleEnabled={googleEnabled} needsUsername={needsUsername} initialError={initialError} onProfile={onProfile} />}
    {!player && !needsUsername && <button className="secondary-button" type="button" onClick={onGuest}>Continue as a guest</button>}
  </Dialog>;
}

function AccountForm({ googleEnabled, needsUsername, initialError, onProfile }: Pick<Props, 'googleEnabled' | 'needsUsername' | 'initialError' | 'onProfile'>) {
  // Switch between an existing account and a new one without leaving the dialog.
  const [creating, setCreating] = useState(false);
  // Keep form inputs available while the server validates credentials.
  const [fields, setFields] = useState({ username: '', email: '', password: '' });
  // Lock submissions while in flight and show the most recent error.
  const [status, setStatus] = useState({ working: false, error: initialError });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus({ working: true, error: '' });
    try {
      const { username, email, password } = fields;
      const result = needsUsername ? await arenaApi.claimProfile(username) :
        creating ? await arenaApi.register(username, email, password) : await arenaApi.login(email, password);
      onProfile(result.player);
    } catch (error) {
      setStatus({ working: false, error: errorMessage(error) });
    }
  }
  return <form className="account-auth-form" onSubmit={submit}>
    <p>{needsUsername ? 'Choose a username to finish signing in with Google.' :
      creating ? 'Create an account to keep your rating, games, and friends.' : 'Sign in to access your account and friends.'}</p>
    {(creating || needsUsername) && <label className="account-auth-field">Username
      <input value={fields.username} required minLength={3} maxLength={20} autoComplete="username" spellCheck={false}
        onChange={(event) => setFields({ ...fields, username: event.target.value })} />
    </label>}
    {!needsUsername && <>
      <label className="account-auth-field">Email
        <input type="email" value={fields.email} maxLength={254} required autoComplete="username"
          onChange={(event) => setFields({ ...fields, email: event.target.value })} data-dialog-focus />
      </label>
      <label className="account-auth-field">Password
        <input type="password" value={fields.password} maxLength={128} minLength={creating ? 4 : undefined}
          required autoComplete={creating ? 'new-password' : 'current-password'} onChange={(event) => setFields({ ...fields, password: event.target.value })} />
      </label>
      {creating && <span className="account-auth-hint">Use at least 4 characters.</span>}
    </>}
    {status.error && <p className="error" role="alert">{status.error}</p>}
    <button className="primary-button" disabled={status.working}>{needsUsername ? 'Save username' : creating ? 'Create account' : 'Sign in'}</button>
    {!needsUsername && <>
      {googleEnabled && <a className="secondary-button account-google" href={arenaApi.googleUrl}>Continue with Google</a>}
      <button className="text-button" type="button" disabled={status.working} onClick={() => {
        setCreating(!creating);
        setFields({ ...fields, password: '' });
        setStatus({ working: false, error: '' });
      }}>{creating ? 'Already have an account? Sign in' : 'Create a MateX account'}</button>
    </>}
  </form>;
}

function SocialSettings({ player, target, onProfile }: { player: Player; target: SocialPlayer | null; onProfile: Props['onProfile'] }) {
  // Keep the signed-in player's current social settings until a fresh response arrives.
  const [state, setState] = useState<SocialState | null>(null);
  // Keep the friend search input while accepting or removing other requests.
  const [username, setUsername] = useState('');
  // Keep report drafts local to this dialog.
  const [reason, setReason] = useState<ReportReason>('harassment');
  // Preserve the optional evidence until the report is submitted.
  const [details, setDetails] = useState('');
  // Prevent overlapping writes and present the latest result beside the controls.
  const [status, setStatus] = useState({ working: false, notice: '', error: '' });

  useEffect(() => {
    const controller = new AbortController();
    arenaApi.social(controller.signal).then(setState).catch((error: unknown) => {
      if (!controller.signal.aborted) setStatus({ working: false, notice: '', error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [player.id]);

  async function run(action: () => Promise<void>, notice: string) {
    setStatus({ working: true, notice: '', error: '' });
    try {
      await action();
      setStatus({ working: false, notice, error: '' });
    } catch (error) {
      setStatus({ working: false, notice: '', error: errorMessage(error) });
    }
  }

  function update(action: SocialAction, notice: string) {
    return run(async () => { setState(await arenaApi.updateSocial(action)); }, notice);
  }

  return <>
    <p>Signed in as <strong>@{player.username}</strong></p>
    {status.error && <p className="error" role="alert">{status.error}</p>}
    {status.notice && <p role="status">{status.notice}</p>}
    {state && <div className="account-sections">
      {target && <section className="account-section" aria-label={`Manage ${target.name}`}>
        <h3>{target.name}</h3>
        <button className="text-button" type="button" disabled={status.working}
          onClick={() => void update({ action: state.blocked.some(({ id }) => id === target.id) ? 'unblock' : 'block', target: target.id }, 'Block settings updated.')}>
          <Shield size={15} /> {state.blocked.some(({ id }) => id === target.id) ? 'Unblock player' : 'Block player'}
        </button>
        <form className="account-form" onSubmit={(event) => {
          event.preventDefault();
          void run(async () => { await arenaApi.report(target.id, reason, details); setDetails(''); }, 'Report submitted privately.');
        }}>
          <label className="settings-label" htmlFor="report-reason">Report reason</label>
          <select id="report-reason" value={reason} onChange={(event) => setReason(event.target.value as ReportReason)}>
            <option value="harassment">Harassment</option><option value="spam">Spam</option><option value="fair-play">Fair play</option><option value="other">Other</option>
          </select>
          <label className="settings-label" htmlFor="report-details">Details (optional)</label>
          <textarea id="report-details" value={details} maxLength={300} rows={2} onChange={(event) => setDetails(event.target.value)} />
          <button className="text-button" disabled={status.working}><Flag size={15} /> Submit report</button>
        </form>
      </section>}
      <section className="account-section">
        <label className="settings-label" htmlFor="challenge-policy">Who can challenge you?</label>
        <select id="challenge-policy" value={state.policy} disabled={status.working}
          onChange={(event) => void update({ action: 'policy', policy: event.target.value as ChallengePolicy }, 'Challenge preferences saved.')}>
          <option value="anyone">Anyone</option><option value="friends">Friends only</option><option value="nobody">Nobody</option>
        </select>
      </section>
      <section className="account-section" aria-label="Friends">
        <h3>Friends</h3>
        <form className="friend-search" onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            setState(await arenaApi.updateSocial({ action: 'request', username }));
            setUsername('');
          }, 'Friend request sent.');
        }}>
          <label className="visually-hidden" htmlFor="friend-username">Friend’s username</label>
          <input id="friend-username" value={username} maxLength={20} required placeholder="Username" onChange={(event) => setUsername(event.target.value)} />
          <button className="text-button" disabled={status.working}><UserPlus size={16} /> Add friend</button>
        </form>
        {state.connections.length ? <ul className="social-list">{state.connections.map(({ player: friend, status: relation }) =>
          <li key={friend.id}><span><strong>@{friend.username}</strong><small>{relation === 'friend' ? 'Friend' : relation === 'incoming' ? 'Incoming request' : 'Request sent'}</small></span>
            {relation === 'incoming' && <button className="text-button" disabled={status.working}
              onClick={() => void update({ action: 'accept', target: friend.id }, 'Friend added.')}>Accept</button>}
            <button className="text-button" disabled={status.working} onClick={() => void update({ action: 'remove', target: friend.id }, 'Friend list updated.')}>
              {relation === 'friend' ? 'Remove' : relation === 'incoming' ? 'Decline' : 'Cancel'}
            </button>
          </li>)}</ul> : <p>No friends or pending requests yet.</p>}
      </section>
      <section className="account-section" aria-label="Blocked players">
        <h3>Blocked players</h3>
        {state.blocked.length ? <ul className="social-list">{state.blocked.map((blocked) => <li key={blocked.id}>
          <span>{blocked.name}</span><button className="text-button" disabled={status.working}
            onClick={() => void update({ action: 'unblock', target: blocked.id }, 'Player unblocked.')}>Unblock</button>
        </li>)}</ul> : <p>No blocked players.</p>}
      </section>
    </div>}
    <button className="secondary-button" type="button" disabled={status.working}
      onClick={() => void run(async () => { await arenaApi.logout(); onProfile(null); }, '')}>Sign out</button>
  </>;
}
