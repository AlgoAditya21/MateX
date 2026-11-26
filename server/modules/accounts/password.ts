import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const OPTIONS = { N: 2 ** 16, r: 8, p: 2, maxmem: 80 * 1024 * 1024 };
const KEY_BYTES = 64;
const DUMMY = `${randomBytes(16).toString('hex')}:${randomBytes(KEY_BYTES).toString('hex')}`;
let active = 0;

function derive(password: string, salt: string) {
  if (active >= 4) throw Object.assign(new Error('Too many login attempts.'), { status: 429 });
  active++;
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEY_BYTES, OPTIONS, (error, result) => {
      active--;
      if (error) reject(error);
      else resolve(result);
    });
  });
}

/** Hashes a new password with a unique salt for the account routes. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt)).toString('hex')}`;
}

/** Checks passwords for the login route and performs equivalent work when the account is missing. */
export async function checkPassword(password: string, stored?: string) {
  const [salt, hash] = (stored ?? DUMMY).split(':') as [string, string];
  return timingSafeEqual(await derive(password, salt), Buffer.from(hash, 'hex')) && Boolean(stored);
}
