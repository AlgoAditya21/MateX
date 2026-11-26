import React, { useId, useMemo, useState } from 'react';
import { Clock3, MoreHorizontal, Search, Swords, X } from 'lucide-react';
import type { useChallenges } from '@/modules/challenges/hooks/useChallenges';
import { clockPresets } from '@/shared/constants';
import type { SocialPlayer, TimeControl } from '@/shared/types';
import { Dialog } from '@/shared/ui/Dialog';
import '@/modules/challenges/Challenges.css';

type ChallengeState = ReturnType<typeof useChallenges>;
type DirectoryProps = {
  controller: ChallengeState;
  playerId: string;
  connected: boolean;
  timeControl: TimeControl;
  onClose: () => void;
  onManage?: (player: SocialPlayer) => void;
};

/** Used by the arena's Online setup to browse connected players and send a casual challenge. */
export function ChallengeDirectory({ controller, playerId, connected, timeControl, onClose, onManage }: DirectoryProps) {
  // Keep the name filter while incoming challenges and presence updates arrive.
  const [search, setSearch] = useState('');
  const { players, inbox, pending, error } = controller;
  const others = useMemo(() => players && [...players.values()]
    .filter((player) => player.id !== playerId)
    .sort((a, b) => Number(a.playing) - Number(b.playing) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
  [players, playerId]);
  const query = search.trim().toLocaleLowerCase();
  const results = others?.filter((player) =>
    player.name.toLocaleLowerCase().includes(query) || player.username?.includes(query.replace(/^@/, '')));

  return <Dialog className="challenge-dialog" label="Play a friend" onDismiss={onClose}>
    <button type="button" className="modal-close" aria-label="Close" onClick={onClose}><X size={19} /></button>
    <h2>Play a friend</h2>
    <p>Send a casual challenge to someone who’s online.</p>
    <Inbox controller={controller} />
    <div className="challenge-directory-heading">
      <h3>Online players{others && <span> · {others.length}</span>}</h3>
      <span><Clock3 size={14} aria-hidden="true" /> {clockPresets[timeControl].label}</span>
    </div>
    <label className="challenge-search">
      <Search size={17} aria-hidden="true" />
      <span className="visually-hidden">Search by display name</span>
      <input data-dialog-focus value={search} maxLength={40} placeholder="Search by name"
        onChange={(event) => setSearch(event.target.value)} />
    </label>
    {!connected ? <p role="status">Connecting to the arena…</p> :
      results === undefined ? !error && <p role="status">Loading online players…</p> :
        results.length ? <ul className="online-list">{results.map((player) =>
          <li key={player.id}>
            <div className="online-player"><strong>{player.name} {player.username && <small>@{player.username}</small>}</strong>
              <span><i className={player.playing ? 'busy' : ''} aria-hidden="true" />{player.playing ? 'In a game' : 'Available'}</span>
            </div>
            <div className="challenge-actions"><button className="text-button" type="button" aria-label={`Challenge ${player.name}`}
              disabled={player.playing || pending || Boolean(inbox.outgoing)}
              onClick={() => void controller.send(player.id, timeControl)}><Swords size={14} aria-hidden="true" /> Challenge</button>
              {onManage && <button className="text-button" type="button" aria-label={`Manage ${player.name}`}
                onClick={() => onManage(player)}><MoreHorizontal size={16} aria-hidden="true" /></button>}</div>
          </li>)}</ul> :
          <p role="status">{others?.length ? 'No players match that name.' : 'No other players are online yet. You can still share an invite link.'}</p>}
  </Dialog>;
}

/** Used below the main navigation to surface challenge actions even when the directory is closed. */
export function ChallengeNotifications({ controller }: { controller: ChallengeState }) {
  const { inbox, error } = controller;
  if (!inbox.outgoing && !inbox.incoming.length && !inbox.notice && !error) return null;
  return <div className="challenge-notifications"><Inbox controller={controller} /></div>;
}

function Inbox({ controller }: { controller: ChallengeState }) {
  const { inbox, pending, error, respond, dismissNotice } = controller;
  const statusId = useId();
  return <div className="challenge-inbox">
    {(error || inbox.notice) && <div className="challenge-notice">
      <span id={statusId} role={error ? 'alert' : 'status'}>{error || inbox.notice}</span>
      <button type="button" aria-label="Dismiss challenge notification" aria-describedby={statusId} onClick={dismissNotice}><X size={16} /></button>
    </div>}
    {inbox.incoming.map((request) => <div className="challenge-request" key={request.id}>
      <div><strong>{request.from.name} challenged you</strong><span>{clockPresets[request.timeControl].label} · Casual</span></div>
      <div className="challenge-actions">
        <button className="primary-button" type="button" disabled={pending} onClick={() => void respond(request.id, 'accept')}>Accept</button>
        <button className="text-button" type="button" disabled={pending} onClick={() => void respond(request.id, 'decline')}>Decline</button>
      </div>
    </div>)}
    {inbox.outgoing && <div className="challenge-request">
      <div><strong>Waiting for {inbox.outgoing.to.name}</strong><span>{clockPresets[inbox.outgoing.timeControl].label} · Casual</span></div>
      <button className="text-button" type="button" disabled={pending}
        onClick={() => inbox.outgoing && void respond(inbox.outgoing.id, 'cancel')}>Cancel challenge</button>
    </div>}
  </div>;
}
