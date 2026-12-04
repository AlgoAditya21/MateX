import React from 'react';
import { ArrowDown } from 'lucide-react';
import scene from '@/assets/arena-cinematic.webp';
import { ArenaTour } from '@/modules/arena/ArenaTour';
import { LandingBoard } from '@/modules/arena/LandingBoard';
import type { LandingSection } from '@/shared/types';
import '@/modules/arena/ArenaLanding.css';

type ArenaLandingProps = {
  activeSection: LandingSection | null;
  onSectionChange: (section: LandingSection | null) => void;
  onOnline: () => void;
  onComputer: () => void;
  onFriend: () => void;
  onArchive: () => void;
  onHelp: () => void;
  onTraining: () => void;
  onLeaderboard: () => void;
};

/** Used by the home page to introduce MateX and open the game and review flows. */
export function ArenaLanding({ onOnline, onComputer, onFriend, onArchive, onHelp, onTraining, onLeaderboard,
  activeSection, onSectionChange }: ArenaLandingProps) {
  return <main className="matex-home" id="main-content" tabIndex={-1}>
    <section className="arena-landing" aria-labelledby="arena-landing-title">
      <div className="landing-copy">
        <div className="landing-title">
          <h1 id="arena-landing-title">A new perspective<br />on every move.</h1>
          <p>From the opening move to the final flag. Play online, study your games, and find your next great move.</p>
        </div>
        <div className="landing-start">
          <p>Challenge a friend, enter rated matchmaking, or take on the computer at your own pace.</p>
          <div className="landing-actions">
            <button className="primary-button" onClick={onOnline}>Play online</button>
            <button className="secondary-button" onClick={onComputer}>Play computer</button>
          </div>
          <a className="landing-explore" href="#tour-play"><ArrowDown size={16} aria-hidden="true" /> Explore MateX</a>
        </div>
      </div>
      <div className="landing-display">
        <img className="landing-art" src={scene} alt="" width={1536} height={1024} fetchPriority="high" />
        <LandingBoard />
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
      </div>
      <div className="landing-shortcuts" aria-label="Arena shortcuts" role="group">
        <button onClick={onFriend}>Play a friend</button>
        <button onClick={onArchive}>Game archive</button>
        <button onClick={onHelp}>How to play</button>
      </div>
    </section>
    <ArenaTour activeSection={activeSection} onSectionChange={onSectionChange} onOnline={onOnline} onComputer={onComputer}
      onTraining={onTraining} onArchive={onArchive} onLeaderboard={onLeaderboard} />
  </main>;
}
