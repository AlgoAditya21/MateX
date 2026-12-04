import type { LandingSection } from '@/shared/types';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownUp, ArrowRight, Bot, Check, ChevronDown, CircleHelp, Flag, Globe2, History,
  Link2, Maximize2, Minimize2, RotateCcw, SlidersHorizontal, Sparkles, Swords, Trophy, UserRound, Users, X, Zap,
} from 'lucide-react';
import { Chess } from 'chess.js';
import type { Color } from 'chess.js';
import { io } from 'socket.io-client';
import '@/styles.css';
import matexMark from '@/assets/matex-mark.svg';
import { AccountCenter } from '@/modules/account';
import { ArenaLanding, MatchPlayers, MatchResultDialog, MatchTimer, useComputerGame } from '@/modules/arena';
import { Board, MoveNotation } from '@/modules/board';
import { ChallengeDirectory, ChallengeNotifications, useChallenges } from '@/modules/challenges';
import { Review } from '@/modules/review';
import { Training } from '@/modules/training';
import { arenaApi } from '@/shared/api';
import { clockPresets, defaultMatchTimer } from '@/shared/constants';
import type { ArenaReply, ArenaSocket, Difficulty, GameMove, GameSnapshot, MoveInput, Player, PracticeSource, ReviewSource, SocialPlayer, TimeControl } from '@/shared/types';
import { Dialog } from '@/shared/ui/Dialog';
import { errorMessage } from '@/shared/utils';

const inviteCode = new URLSearchParams(location.search).get('invite');
const difficulties: readonly Difficulty[] = ['Casual', 'Club', 'Expert'];
const noMoves: readonly GameMove[] = [];

type Page = 'home' | 'play' | 'training' | 'review' | 'leaderboard';
type Mode = 'online' | 'computer';
type RankingSort = 'rating' | 'wins';
type LobbyAction = 'match' | 'create' | 'join' | 'leave' | 'challenge' | 'presence';

function Rankings() {
  const [by, setBy] = useState<RankingSort>('rating');
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    arenaApi.leaderboard(by)
      .then((body) => { if (active) setPlayers(body.players); })
      .catch((err: unknown) => { if (active) setError(errorMessage(err)); });
    return () => { active = false; };
  }, [by]);
  function sort(next: RankingSort) {
    if (by === next) return;
    setError('');
    setPlayers(null);
    setBy(next);
  }
  return <main className="rankings page" id="main-content" tabIndex={-1}>
    <div className="page-heading"><div><h1>Leaderboard</h1><p>Standings from rated games played in the arena.</p></div></div>
    <section className="panel ranking-panel" aria-labelledby="standings-title">
      <div className="ranking-toolbar">
        <div className="panel-title"><span className="panel-icon"><Trophy size={18} /></span><h2 id="standings-title">Rated standings</h2></div>
        <div className="ranking-controls" role="group" aria-label="Sort standings">
          <button className={by === 'rating' ? 'active' : ''} aria-pressed={by === 'rating'} onClick={() => sort('rating')}>By rating</button>
          <button className={by === 'wins' ? 'active' : ''} aria-pressed={by === 'wins'} onClick={() => sort('wins')}>By wins</button>
        </div>
      </div>
      {error ? <div className="ranking-empty" role="alert">{error}</div> : players?.length ?
        <table><thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Rating</th><th scope="col">Wins</th><th scope="col">Games</th></tr></thead>
          <tbody>{players.map((player, index) => <tr key={player.id}><td>{index + 1}</td><th scope="row">{player.name}</th><td>{player.rating}</td><td>{player.wins}</td><td>{player.games}</td></tr>)}</tbody></table>
        : <div className="ranking-empty" role="status"><span className="empty-icon"><Trophy size={22} /></span>
          {players ? <><strong>No ranked players yet</strong><span>Complete a rated game to enter the leaderboard.</span></> : 'Loading rankings…'}</div>}
    </section>
  </main>;
}

function App() {
  // Open deep links in the playable arena and give regular visits the cinematic landing.
  const [homeSection, setHomeSection] = useState<LandingSection | null>(null);
  const [page, setPage] = useState<Page>(inviteCode ? 'play' : 'home');
  // Pass the game selected from the arena to the replay page on entry.
  const [reviewGameSource, setReviewGameSource] = useState<ReviewSource | null>(null);
  // Preserve the selected game while moving between the arena, review, and training.
  const [practiceSource, setPracticeSource] = useState<PracticeSource | null>(null);
  // Keep the player's next-game clock choice for local play, matchmaking, and friend games.
  const [timeControl, setTimeControl] = useState<TimeControl>(defaultMatchTimer);
  // Subscribe to the online directory only while the player is browsing it.
  const [directoryOpen, setDirectoryOpen] = useState(false);
  // Keep the account dialog independent of game navigation and allow opening a specific player.
  const [accountView, setAccountView] = useState<{ target: SocialPlayer | null } | null>(null);
  // Keep the server's OAuth availability and onboarding status for the account dialog.
  const [authStatus, setAuthStatus] = useState({ googleEnabled: false, needsUsername: false, error: '' });
  // Keep the selected workspace layout as the player switches pages during a game.
  const [focusMode, setFocusMode] = useState(false);
  const [mode, setMode] = useState<Mode>(inviteCode ? 'online' : 'computer');
  // Keep a dismissed result closed across updates while allowing the player to reopen it.
  const [resultViews, setResultViews] = useState<Partial<Record<Mode, { id: string; open: boolean }>>>({});
  const [player, setPlayer] = useState<Player | null>(null);
  const [connected, setConnected] = useState(false);
  const [queue, setQueue] = useState(false);
  const [invite, setInvite] = useState('');
  const [joiningInvite, setJoiningInvite] = useState(Boolean(inviteCode));
  const [action, setAction] = useState<LobbyAction | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [help, setHelp] = useState(false);
  const [game, setGame] = useState<GameSnapshot | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [difficulty, setDifficulty] = useState<Difficulty>('Club');
  const [flipped, setFlipped] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);
  const [resign, setResign] = useState(false);
  const socket = useRef<ArenaSocket | null>(null);
  const activeGame = useRef<string | null>(null);

  useEffect(() => {
    const tourHash = /^#tour-(play|training|review|leaderboard)$/.test(location.hash);
    if (tourHash && page === 'home') {
      document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
      return;
    }
    if (tourHash) history.replaceState(null, '', location.pathname + location.search);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [page]);

  useEffect(() => {
    let active = true;
    arenaApi.session().then((body) => {
      if (!active) return;
      setPlayer((previous) => previous ?? body.player);
      const url = new URL(location.href);
      const outcome = url.searchParams.get('auth');
      setAuthStatus({
        googleEnabled: body.googleEnabled, needsUsername: body.needsUsername,
        error: outcome === 'failed' ? 'Google sign-in could not be completed. Try again.' : '',
      });
      if (outcome) {
        url.searchParams.delete('auth');
        history.replaceState(null, '', url);
      }
      if (outcome === 'failed' || body.needsUsername) setAccountView({ target: null });
    }).catch((error: unknown) => {
      if (active) setError(errorMessage(error));
    });
    return () => { active = false; };
  }, []);

  const playerId = player?.id;
  const username = player?.username;

  useEffect(() => {
    activeGame.current = null;
    setGame(null);
    setDirectoryOpen(false);
  }, [playerId]);

  useEffect(() => {
    if (!playerId) return;
    let disposed = false;
    const client: ArenaSocket = io({ transports: ['websocket'] });
    socket.current = client;
    client.on('connect', () => {
      setConnected(true);
      setError('');
    });
    client.on('disconnect', () => {
      setConnected(false);
      setQueue(false);
    });
    client.on('connect_error', () => {
      setConnected(false);
      setError('Could not connect to the arena.');
    });
    client.on('game', (next) => {
      setGame((previous) => previous?.id === next.id && previous.version > next.version ? previous : next);
      const time = performance.now();
      setReceivedAt(time);
      setNow(time);
      setQueue(false);
      setInvite('');
      setResign(false);
      if (!next.result && activeGame.current !== next.id) {
        setDirectoryOpen(false);
        setPage('play');
        setMode('online');
        setFlipped(false);
      }
      activeGame.current = next.id;
      if (next.result && next.result.ratingDelta !== null && next.rated) {
        arenaApi.session().then((body) => { if (!disposed) setPlayer(body.player); }).catch(() => {});
      }
    });
    return () => {
      disposed = true;
      client.disconnect();
      socket.current = null;
    };
  }, [playerId, username]);

  const bot = useComputerGame(timeControl, difficulty, playerId);
  const { board: botBoard, thinking: botThinking, play: playComputerMove } = bot;
  const onlineBoard = useMemo(() => game ? new Chess(game.fen) : new Chess(), [game]);

  useEffect(() => {
    if (mode !== 'online' || !game || game.result) return;
    const timer = setInterval(() => setNow(performance.now()), 200);
    return () => clearInterval(timer);
  }, [mode, game]);

  const online = mode === 'online';
  const visibleGame = online ? game : null;
  const myColor = visibleGame && visibleGame.players.b.id === playerId ? 'b' : 'w';
  const other = myColor === 'w' ? 'b' : 'w';
  const board = online ? onlineBoard : botBoard;
  const botHistory = useMemo(() => botBoard.history({ verbose: true }), [botBoard]);
  const moves = online ? visibleGame?.moves ?? noMoves : botHistory;
  const onlineActive = Boolean(visibleGame && !visibleGame.result);
  const canMove = !pending && (online
    ? onlineActive && connected && board.turn() === myColor
    : !bot.result && !botThinking);
  const result = online ? visibleGame?.result ?? null : bot.result;

  const command = useCallback(async <T extends object>(send: (client: ArenaSocket) => Promise<ArenaReply<T>>): Promise<T> => {
    const client = socket.current;
    if (!client?.connected) throw new Error('Connecting to the arena. Try again in a moment.');
    const reply = await send(client.timeout(5000));
    if ('error' in reply) throw new Error(reply.error);
    return reply;
  }, []);
  const challenges = useChallenges(connected ? socket.current : null, directoryOpen, command);

  async function lobby(kind: LobbyAction, control = timeControl) {
    setError('');
    if (authStatus.needsUsername) {
      setAccountView({ target: null });
      return;
    }
    if (!player) {
      setAction(kind);
      return;
    }
    if (kind === 'challenge') {
      setDirectoryOpen(true);
      return;
    }
    if (kind === 'presence') return;
    setPending(true);
    try {
      if (kind === 'match') {
        const previousGame = activeGame.current;
        const reply = await command((client) => client.emitWithAck('queue:join', { timeControl: control }));
        setInvite('');
        if ('waiting' in reply && activeGame.current === previousGame) setQueue(true);
      } else if (kind === 'create') {
        const reply = await command((client) => client.emitWithAck('invite:create', { timeControl: control }));
        setQueue(false);
        setInvite(`${location.origin}/?invite=${reply.code}`);
      } else if (kind === 'join') {
        const code = inviteCode;
        if (!code) throw new Error('This invite link is incomplete.');
        await command((client) => client.emitWithAck('invite:join', { code }));
        setJoiningInvite(false);
        history.replaceState(null, '', location.pathname);
      } else {
        await command((client) => client.emitWithAck('lobby:leave', {}));
        setInvite('');
        setQueue(false);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    if (connected && action) {
      setAction(null);
      void lobby(action);
    }
  }, [connected, action]);

  async function createPlayer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const body = await arenaApi.createPlayer(name);
      setPlayer(body.player);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Select the invite link to copy it.');
    }
  }

  const move = useCallback(async (next: MoveInput) => {
    if (!canMove) return;
    if (!online) {
      playComputerMove(next);
      return;
    }
    if (!game) return;
    setPending(true);
    try {
      await command((client) => client.emitWithAck('game:move', { id: game.id, version: game.version, ...next }));
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }, [canMove, online, game, command, playComputerMove]);

  function resetBot() {
    bot.reset();
    setFlipped(false);
  }

  async function resignGame() {
    setResign(false);
    if (!game) return;
    try {
      await command((client) => client.emitWithAck('game:resign', { id: game.id }));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function selectMode(next: Mode) {
    setMode(next);
    setFlipped(false);
    setError('');
  }

  function startPlaying(next: Mode) {
    selectMode(next);
    setPage('play');
  }

  function openArchive() {
    if (page === 'review') return;
    setReviewGameSource(null);
    setPage('review');
  }

  function time(color: Color) {
    if (!online) return bot.time(color);
    if (!visibleGame) return clockPresets[timeControl].initial;
    const remaining = visibleGame.clocks[color];
    return onlineActive && color === board.turn() ? Math.max(0, remaining - Math.max(0, now - receivedAt)) : remaining;
  }

  const text = online && queue ? 'Searching for an opponent'
    : result ? result.winner ? result.winner === myColor ? 'You win' : 'You lost' : 'Draw'
    : online ? onlineActive ? !connected ? 'Reconnecting to your match' : board.turn() === myColor ? 'Your turn' : 'Opponent’s turn' : 'Waiting for a match'
    : botThinking ? 'Computer is thinking' : 'Your turn';
  const ratingChange = result?.ratingDelta == null ? null : result.ratingDelta * (myColor === 'w' ? 1 : -1);
  const opponent = {
    name: online ? visibleGame?.players[other].name ?? 'Opponent' : 'Computer',
    caption: online ? visibleGame ? `${visibleGame.players[other].rating} Elo` : 'Online' : difficulty,
    computer: !online,
    active: online ? onlineActive && board.turn() === other : botThinking,
    color: other,
    time: time(other),
  } as const;
  const self = {
    name: player?.name ?? 'You',
    caption: online && player ? `${player.rating} Elo` : 'Your side',
    active: !result && (online ? onlineActive && board.turn() === myColor : !botThinking),
    color: myColor,
    time: time(myColor),
  } as const;
  const resultDetail = result && visibleGame?.rated
    ? `${result.reason} · ${ratingChange === null ? 'Saving rating…' : `${ratingChange >= 0 ? '+' : ''}${ratingChange} Elo`}`
    : result?.reason;
  const resultId = visibleGame?.id ?? bot.round;
  const resultView = resultViews[mode];
  const isNewResult = resultView?.id !== resultId;
  const resultClock = visibleGame?.timeControl ?? bot.activeControl ?? timeControl;
  const won = result?.winner === myColor;
  const winner = result?.winner && visibleGame?.players[result.winner];
  const winnerName = result?.winner ? winner?.username || winner?.name || (won ? username || self.name : opponent.name) : null;
  const opponentId = visibleGame?.players[other].id;
  const incomingRematch = challenges.inbox.incoming.find((request) => request.from.id === opponentId && request.timeControl === resultClock);
  const outgoing = challenges.inbox.outgoing;
  const outgoingRematch = outgoing?.to.id === opponentId && outgoing?.timeControl === resultClock ? outgoing : null;
  const canStartAgain = !online || (connected && !queue && !pending && !challenges.pending && result?.ratingDelta != null);
  const canRematch = canStartAgain && (!online || Boolean(opponentId && !outgoing));
  const resultStatus = !online ? undefined : !connected ? 'Reconnecting to the arena…' : result?.ratingDelta == null ? 'Saving match result…'
    : outgoingRematch ? `Waiting for ${opponent.name} to accept.`
      : incomingRematch ? `${opponent.name} wants to play again.` : challenges.inbox.notice;

  function setResultOpen(open: boolean) {
    setResultViews((previous) => ({ ...previous, [mode]: { id: resultId, open } }));
  }

  async function newGameFromResult() {
    setResultOpen(false);
    if (!online) {
      resetBot();
      return;
    }
    if (outgoingRematch) await challenges.respond(outgoingRematch.id, 'cancel');
    setTimeControl(resultClock);
    await lobby('match', resultClock);
  }

  function rematch() {
    if (!canRematch) return;
    if (!online) {
      setResultOpen(false);
      setTimeControl(resultClock);
      resetBot();
    } else if (incomingRematch) {
      void challenges.respond(incomingRematch.id, 'accept');
    } else if (opponentId) {
      void challenges.send(opponentId, resultClock);
    }
  }

  function dismissDialog() {
    setHelp(false);
    setAction(null);
    setResign(false);
    setError('');
  }

  function reviewGame(analyze = false) {
    const notation = new Chess();
    for (const move of moves) notation.move(move);
    notation.setHeader('White', visibleGame?.players.w.name ?? player?.name ?? 'You');
    notation.setHeader('Black', visibleGame?.players.b.name ?? 'Computer');
    if (result) notation.setHeader('Result', result.winner === 'w' ? '1-0' : result.winner === 'b' ? '0-1' : '1/2-1/2');
    setReviewGameSource({ pgn: notation.pgn(), color: myColor, analyze });
    setPage('review');
  }

  return <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="topbar" data-tour-home={page === 'home' || undefined}>
      <div className="top-inner">
        <button className="brand" onClick={() => setPage('home')} aria-label="MateX home">
          <img src={matexMark} className="brand-mark" alt="" width={44} height={44} />
          <span>Mate<span className="brand-x">X</span></span>
        </button>
        <nav aria-label="Main navigation">
          <button className={page === 'play' ? 'nav-current' : ''} aria-current={page === 'play' ? 'page' : undefined} onClick={() => setPage('play')}>Play</button>
          <button className={page === 'training' ? 'nav-current' : ''} aria-current={page === 'training' ? 'page' : undefined} onClick={() => setPage('training')}>Training</button>
          <button className={page === 'review' ? 'nav-current' : ''} aria-current={page === 'review' ? 'page' : undefined} onClick={openArchive}>Review</button>
          <button className={page === 'leaderboard' ? 'nav-current' : ''} aria-current={page === 'leaderboard' ? 'page' : undefined} onClick={() => setPage('leaderboard')}>Leaderboard</button>
        </nav>
        {player ? <button className="account account-trigger" type="button" aria-label="Open account and friends"
          onClick={() => setAccountView({ target: null })} title={connected ? 'Visible to other online players' : 'Connecting to the arena'}>
          <span className="account-icon"><UserRound size={16} aria-hidden="true" />{connected && <i className="account-online" />}</span>
          <span>{player.username ? `@${player.username}` : player.name}</span><span className="visually-hidden">{connected ? 'Online' : 'Connecting'}</span>
        </button> : <button className="text-button join-online" onClick={() => setAccountView({ target: null })}>
          Sign in
        </button>}
      </div>
    </header>

    {!directoryOpen && <ChallengeNotifications controller={challenges} />}

    {page === 'home' ? <ArenaLanding
      activeSection={homeSection}
      onSectionChange={setHomeSection}
      onTraining={() => setPage('training')}
      onLeaderboard={() => setPage('leaderboard')}
      onOnline={() => startPlaying('online')}
      onComputer={() => startPlaying('computer')}
      onFriend={() => { startPlaying('online'); void lobby('challenge'); }}
      onArchive={openArchive}
      onHelp={() => setHelp(true)} /> :
      page === 'leaderboard' ? <Rankings /> : page === 'training' ? <Training practice={practiceSource} /> : page === 'review' ?
      <Review playerId={playerId} completedGameId={`${game?.result?.ratingDelta != null ? game.id : ''}/${bot.archivedId ?? ''}`}
        initialGame={reviewGameSource} onPractice={(source) => { setPracticeSource(source); setPage('training'); }} /> :
      <main className={`page arena${focusMode ? ' arena-focused' : ''}`} id="main-content" tabIndex={-1}>
        <div className="page-heading arena-heading">
          <div><h1>{onlineActive ? 'Live match' : 'Play chess'}<span aria-hidden="true">.</span></h1>
            <p>{online ? visibleGame?.rated ? 'Rated online match' : visibleGame ? 'Friend match' : 'Online arena' : 'Play against the computer'}</p></div>
          <button className="help-button" onClick={() => setHelp(true)}><CircleHelp size={17} aria-hidden="true" /><span>How to play</span></button>
        </div>
        <div className="arena-grid">
          <MatchPlayers players={flipped ? [self, opponent] : [opponent, self]}
            status={text} detail={online && queue ? undefined : resultDetail} busy={online ? queue || (onlineActive && !connected) : botThinking}
            error={action ? '' : error} />

          <section className="play-area" aria-label="Game board">
            <Board key={online ? game?.id || 'lobby' : bot.round} chess={board}
              lastMove={moves.at(-1)}
              color={flipped ? other : myColor} playColor={myColor} canMove={canMove} onMove={move} />
          </section>
          <div className="arena-controls">
            <div className="board-actions" role="group" aria-label="Board controls">
              <button onClick={() => setFlipped((value) => !value)}><ArrowDownUp size={15} aria-hidden="true" /><span>Flip board</span></button>
              {onlineActive && <button disabled={!connected} onClick={() => setResign(true)}><Flag size={15} aria-hidden="true" /><span>Resign</span></button>}
              {onlineActive && player?.username && visibleGame && <button type="button"
                onClick={() => { setDirectoryOpen(false); setAccountView({ target: visibleGame.players[other] }); }}>
                <UserRound size={15} aria-hidden="true" /><span>Opponent</span>
              </button>}
              {result && <>
                <button type="button" onClick={() => setResultOpen(true)}><Trophy size={15} aria-hidden="true" /><span>Match result</span></button>
                <button onClick={() => reviewGame()}><History size={15} aria-hidden="true" /><span>Review game</span></button>
                <button className="analyze-button" onClick={() => reviewGame(true)} disabled={!moves.length}>
                  <Sparkles size={15} aria-hidden="true" /><span>AI Analyze</span>
                </button>
                {!online && bot.archiveError && <button type="button" onClick={() => void bot.retryArchive()}>Retry saving game</button>}
              </>}
              <button className="focus-button" aria-controls="game-setup" aria-pressed={focusMode} onClick={() => setFocusMode((value) => !value)}>
                {focusMode ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
                <span>{focusMode ? 'Exit focus' : 'Focus mode'}</span>
              </button>
            </div>
            {!online && bot.archiveError && <p className="error" role="status">Could not save this game. {bot.archiveError}</p>}
          </div>

          <aside className="sidebar" aria-label="Game tools">
            <MatchTimer selected={timeControl}
              active={online ? (onlineActive ? visibleGame?.timeControl : undefined) : (!bot.result ? bot.activeControl : undefined)}
              locked={online && (queue || Boolean(invite) || pending)} invited={online && joiningInvite}
              onSelect={setTimeControl} />
            <MoveNotation key={online ? visibleGame?.id || 'online-lobby' : `computer-${bot.round}`} moves={moves} />
            <section className="panel setup-panel" id="game-setup" aria-labelledby="setup-title" hidden={focusMode}>
              <div className="panel-title"><span className="panel-icon"><SlidersHorizontal size={18} /></span><h2 id="setup-title">Game setup</h2></div>
              <div className="mode-switch" role="group" aria-label="Game mode">
                <button aria-pressed={!online} className={!online ? 'active' : ''} onClick={() => selectMode('computer')}><Bot size={18} /> Computer</button>
                <button aria-pressed={online} className={online ? 'active' : ''} onClick={() => selectMode('online')}><Globe2 size={17} /> Online</button>
              </div>
              {online ? <>
                {joiningInvite ? <button className="primary-button" disabled={pending || Boolean(player && !connected)} onClick={() => lobby('join')}><Link2 size={17} /> Accept friend invite</button> :
                  !onlineActive && <button className="primary-button" disabled={pending || Boolean(visibleGame?.result && ratingChange === null) || Boolean(player && !connected)}
                    onClick={() => lobby(queue ? 'leave' : 'match')}><Swords size={17} /> {queue ? 'Cancel matchmaking' : 'Find a rated match'} {!queue && <ArrowRight size={16} />}</button>}
                {!onlineActive && !joiningInvite && <button className="secondary-button"
                  disabled={pending || Boolean(visibleGame?.result && ratingChange === null) || Boolean(player && !connected)}
                  onClick={() => lobby('challenge')}><Users size={17} /> Play a friend</button>}
                {!onlineActive && <button className="secondary-button" disabled={pending || Boolean(player && !connected)}
                  onClick={() => invite ? copyInvite() : lobby('create')}>{copied ? <Check size={17} /> : <Link2 size={17} />} {copied ? 'Link copied' : invite ? 'Copy invite link' : 'Create invite link'}</button>}
                {invite && <><input className="invite-link" aria-label="Friend invite link" value={invite} readOnly onFocus={(event) => event.target.select()} />
                  <button className="secondary-button" disabled={pending || !connected} onClick={() => lobby('leave')}>Cancel invite</button></>}
              </> : <>
                <label className="settings-label" htmlFor="difficulty">Difficulty</label>
                <div className="select-wrap"><Zap size={16} /><select id="difficulty" value={difficulty} onChange={(event) => {
                  const next = difficulties.find((level) => level === event.target.value);
                  if (next) setDifficulty(next);
                }}>
                  {difficulties.map((level) => <option key={level}>{level}</option>)}
                </select><ChevronDown size={16} /></div>
                <button className="primary-button" onClick={resetBot}><RotateCcw size={17} /> New game <ArrowRight size={16} /></button>
              </>}
            </section>
          </aside>
        </div>
      </main>}

    {directoryOpen && playerId && <ChallengeDirectory controller={challenges} playerId={playerId}
      connected={connected} timeControl={timeControl} onClose={() => setDirectoryOpen(false)}
      onManage={player?.username ? (target) => { setDirectoryOpen(false); setAccountView({ target }); } : undefined} />}

    {accountView && <AccountCenter player={player} target={accountView.target}
      googleEnabled={authStatus.googleEnabled} needsUsername={authStatus.needsUsername} initialError={authStatus.error}
      onClose={() => setAccountView(null)}
      onGuest={() => { setAccountView(null); void lobby('presence'); }}
      onProfile={(next) => {
        setPlayer(next);
        if (!next) setAction(null);
        setAuthStatus((previous) => ({ ...previous, needsUsername: false, error: '' }));
        setReviewGameSource(null);
        setPracticeSource(null);
        setAccountView(null);
      }} />}

    {!accountView && ((action && !player) || help || resign) && (
      <Dialog label={help ? 'How to play' : resign ? 'Resign game' : 'Create player'} onDismiss={dismissDialog}>
        <button className="modal-close" aria-label="Close" onClick={dismissDialog}><X size={19} /></button>
        {help ? <><h2>How to play</h2><p>Select a piece and a highlighted square, or drag a piece to its destination.</p><p>On the keyboard, use the arrow keys to navigate and Enter or Space to select a square.</p><p>Choose 5, 10, 15, or 20 minutes per side before you play. The computer timer starts with your first move. Rated matches share one Elo rating, and friend invites are casual.</p></> :
          resign ? <><h2>Resign this game?</h2><p>Your opponent will win the game.</p><button className="primary-button danger-button" onClick={resignGame}><Flag size={17} /> Resign game</button></> :
          <><form onSubmit={createPlayer}><h2>Join the arena</h2><p>Choose a display name. Other players can find and challenge you while you’re online.</p>
            <label className="settings-label" htmlFor="player-name">Display name</label>
            <input id="player-name" className="name-input" data-dialog-focus value={name} maxLength={20} placeholder="Guest" onChange={(event) => setName(event.target.value)} />
            {error && <div className="error" role="alert">{error}</div>}
            <button className="primary-button" disabled={pending}>Continue <ArrowRight size={16} /></button>
          </form><button className="secondary-button" type="button" onClick={() => setAccountView({ target: null })}>Sign in or create an account</button></>}
      </Dialog>
    )}

    {page === 'play' && result && (isNewResult || resultView?.open) && !accountView && !directoryOpen && !help && !resign && !(action && !player) && (
      <MatchResultDialog key={`${mode}:${resultId}`} winnerName={winnerName} won={won} celebrate={won && isNewResult}
        reason={result.reason} clockLabel={clockPresets[resultClock].label} canAnalyze={moves.length > 0}
        canStart={canStartAgain} canRematch={canRematch} status={resultStatus} error={online ? challenges.error : undefined}
        rematchLabel={outgoingRematch ? 'Rematch requested' : incomingRematch ? 'Accept rematch' : 'Rematch'}
        onAnalyze={() => { setResultOpen(false); reviewGame(true); }} onNewGame={() => void newGameFromResult()}
        onRematch={rematch} onDismiss={() => setResultOpen(false)} />
    )}
  </>;
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root.');
createRoot(root).render(<App />);
