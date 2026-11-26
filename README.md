# MateX

![MateX](images/image.png)

MateX is a real-time multiplayer chess arena built with React, Vite, Express, Socket.IO, and PostgreSQL. It combines fast, low-latency online play with rated matchmaking, friend challenges, computer practice, PGN game review, and automated personal puzzle generation.

## Features

- **Real-Time Multiplayer Arena:** Smooth, low-latency gameplay powered by WebSockets (`Socket.IO`) with server-authoritative move validation, turn order, and live clocks.
- **Rated Matchmaking & Elo System:** Compete across **Bullet (1+0)**, **Blitz (5+0)**, and **Rapid (10+5)** time controls with a unified Elo rating (starting at 1200, $K=32$).
- **Play with Friends:** Search the live online directory to send direct challenges, or generate shareable invite links for friends.
- **Google Sign-In & Guest Play:** Jump straight in as a guest, or sign in with Google (powered by **Clerk**) to claim a unique username, sync your profile across devices, and manage your friends list and challenge privacy settings.
- **Practice Against the Computer:** Play offline or warm up against a built-in chess engine running in a dedicated browser Web Worker so the UI stays responsive.
- **PGN Game Review & Personal Puzzles:** Review completed games move-by-move, and automatically generate personal practice puzzles from missed mate-in-one and immediate material wins under **Training → Personal**.
- **Durable Match Recovery:** Backed by PostgreSQL, the server checkpoints every accepted move and clock deadline so active matches can seamlessly resume after a restart.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, `chess.js`, Web Workers
- **Backend:** Node.js, Express 5, Socket.IO
- **Authentication:** Clerk (`@clerk/react` & `@clerk/backend`)
- **Database:** PostgreSQL (`pg`) with automatic in-memory fallback for local development

## Getting Started

### Prerequisites

- Node.js `>=22.18`
- npm

### Run Locally

1. **Install dependencies:**
   ```sh
   npm ci
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your Clerk keys (or leave `DATABASE_URL` commented out to use the built-in in-memory store):
   ```sh
   cp .env.example .env
   ```

3. **Start the development server:**
   ```sh
   npm run dev
   ```

4. Open [http://localhost:5173](http://localhost:5173) in your browser.

## Verification

```sh
npm run build
npm test
```
