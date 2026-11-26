import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io } from 'socket.io-client';
import { createApp } from '../server/index.js';

export async function startTestApp(databaseUrl = '', options = {}) {
  const app = await createApp({ databaseUrl, secure: false, ...options });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const url = `http://127.0.0.1:${app.server.address().port}`;
  return connectTestApp(url, () => app.close());
}

export function connectTestApp(url, stop = async () => {}) {
  const sockets = new Set();
  url = new URL(url).origin;

  async function connect(cookie, prepare) {
    const client = io(url, {
      transports: ['websocket'], reconnection: false, timeout: 5000, autoConnect: false,
      extraHeaders: { Origin: url, ...(cookie ? { Cookie: cookie } : {}) },
    });
    sockets.add(client);
    const ready = new Promise((resolve, reject) => {
      client.once('connect', resolve);
      client.once('connect_error', reject);
    });
    prepare?.(client);
    client.connect();
    await ready;
    return client;
  }

  return {
    url,
    connect,
    async player(name) {
      const response = await fetch(`${url}/api/session`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ name }),
      });
      assert.equal(response.status, 201);
      const cookie = response.headers.get('set-cookie').split(';')[0];
      const { player } = await response.json();
      return { ...player, cookie, socket: await connect(cookie) };
    },
    async close() {
      for (const client of sockets) client.disconnect();
      await stop();
    },
  };
}

export function nextGame(socket, predicate = () => true) {
  return nextEvent(socket, 'game', predicate);
}

export function nextEvent(socket, event, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timed out waiting for ${event}`));
    }, 6000);
    function onEvent(data) {
      if (!predicate(data)) return;
      clearTimeout(timeout);
      socket.off(event, onEvent);
      resolve(data);
    }
    socket.on(event, onEvent);
  });
}

export function command(socket, event, payload = {}) {
  return socket.timeout(5000).emitWithAck(event, payload);
}
