// Runs jobs one after another, in the order they came. Used where work done
// side by side would hurt the live balls.

export class TooBusyError extends Error {}

// Returns a function that queues a job and resolves with its result. It throws
// a TooBusyError if maxWaiting jobs are already there.
export function createQueue(maxWaiting) {
  let waiting = 0; // including the running one
  let lastJob = Promise.resolve();

  return async function runInQueue(job) {
    if (waiting >= maxWaiting) throw new TooBusyError('Too many jobs are waiting');
    waiting += 1;
    const result = lastJob.then(job).finally(() => { waiting -= 1; });
    lastJob = result.catch(() => {}); // one failure must not stop the queue
    return result;
  };
}
