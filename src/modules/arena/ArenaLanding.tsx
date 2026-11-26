import React from 'react';
import scene from '@/assets/arena-cinematic.webp';
import { LandingBoard } from '@/modules/arena/LandingBoard';
import '@/modules/arena/ArenaLanding.css';

type ArenaLandingProps = {
  onOnline: () => void;
  onComputer: () => void;
  onFriend: () => void;
  onArchive: () => void;
  onHelp: () => void;
};

/** Used by the home page to introduce MateX and open the game and review flows. */
export function ArenaLanding({ onOnline, onComputer, onFriend, onArchive, onHelp }: ArenaLandingProps) {
  return <main className="arena-landing" id="main-content" tabIndex={-1}>
    <img className="landing-art" src={scene} alt="" width={1536} height={1024} fetchPriority="high" />
    <LandingBoard />
    <div className="landing-copy">
      <div className="landing-title">
        <h1>A new perspective<br />on every move.</h1>
        <p>From the opening move to the final flag. Play online, study your games, and find your next great move.</p>
      </div>
      <div className="landing-start">
        <p>Challenge a friend, enter rated matchmaking, or take on the computer at your own pace.</p>
        <div className="landing-actions">
          <button className="primary-button" onClick={onOnline}>Play online</button>
          <button className="secondary-button" onClick={onComputer}>Play computer</button>
        </div>
      </div>
    </div>
    <div className="landing-preview-clocks" aria-hidden="true">
      <div><span>White</span><strong>04:35</strong></div>
      <div><span>Black</span><strong>03:12</strong></div>
    </div>
    <div className="landing-preview-moves" aria-hidden="true">
      <div><span>3.</span><span>Bb5</span><span>a6</span></div>
      <div><span>4.</span><span>Ba4</span><span>Nf6</span></div>
      <div className="landing-preview-current"><span>5.</span><span>O-O</span><span>Be7</span></div>
      <div><span>6.</span><span>Re1</span><span>b5</span></div>
    </div>
    <div className="landing-shortcuts" aria-label="Arena shortcuts" role="group">
      <button onClick={onFriend}>Play a friend</button>
      <button onClick={onArchive}>Game archive</button>
      <button onClick={onHelp}>How to play</button>
    </div>
  </main>;
}
