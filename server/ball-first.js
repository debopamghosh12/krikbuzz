// Gives the live ball priority over everything else.
//
// On a small CPU a burst of requests can hold up a ball that is being stored at
// the same moment. The simulator emits 'ball_soon' shortly before each ball. From
// then until the ball has been sent, other work waits. That is a fraction of a
// second, and nobody notices it in a chat message.

const MAX_WAIT_MS = 1_000; // if the ball does not come, for example without a database

// Returns ballFirst(): await it before work that can wait.
export function createBallFirst(events) {
  let ballSent = null; // a promise while a ball is on its way
  let release = () => {};

  events.on('ball_soon', () => {
    release();
    ballSent = new Promise((resolve) => {
      const timer = setTimeout(() => release(), MAX_WAIT_MS);
      release = () => {
        clearTimeout(timer);
        ballSent = null;
        resolve();
      };
    });
  });
  // The hub sends the ball in this same turn of the event loop, or right after.
  events.on('ball', () => setImmediate(() => release()));

  return async function ballFirst() {
    if (ballSent) await ballSent;
  };
}
