// Password hashing. bcrypt is slow on purpose, and on a 0.1 CPU server one hash
// takes over a second. It runs on another thread, but shares our small CPU
// allowance with the live balls, so only one hash runs at a time.
import bcrypt from 'bcrypt';

const COST = 10;
const MAX_WAITING = 100;

// A real hash of a random password nobody has. Comparing with it makes a login
// with an unknown email take as long as one with a wrong password.
const NOBODY = '$2b$10$xDNZu3oa4RcvtbDXBq/c.uDfON9jqjpN9KfSfq/IdvO3E1iOYzqWu';

export class TooBusyError extends Error {}

let waiting = 0;
let lastJob = Promise.resolve();

// Runs the jobs one after another, in the order they came.
function oneAtATime(job) {
  if (waiting >= MAX_WAITING) throw new TooBusyError('Too many password checks are waiting');
  waiting += 1;
  const result = lastJob.then(job).finally(() => { waiting -= 1; });
  lastJob = result.catch(() => {}); // one failure must not stop the queue
  return result;
}

export async function hashPassword(password) {
  return oneAtATime(() => bcrypt.hash(password, COST));
}

export async function isRightPassword(password, passwordHash) {
  return oneAtATime(() => bcrypt.compare(password, passwordHash));
}

// Judges one login: 'right', 'wrong', or 'blocked' after too many failures.
// passwordHash is null when the email is unknown. The answer is then 'wrong'.
//
// The limit is read and updated inside the job. Jobs run one at a time, so each
// one sees the result of every guess before it: guesses sent at the same moment
// cannot slip past the limit, and right passwords never count towards it.
export async function judgeLogin(loginLimit, email, password, passwordHash) {
  return oneAtATime(async () => {
    if (loginLimit.isBlocked(email)) return 'blocked'; // without hashing
    const matches = await bcrypt.compare(password, passwordHash ?? NOBODY);
    if (!matches || passwordHash === null) {
      loginLimit.addFailure(email);
      return 'wrong';
    }
    loginLimit.clear(email);
    return 'right';
  });
}
