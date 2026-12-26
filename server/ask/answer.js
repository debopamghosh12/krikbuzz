// Joins the answers of up to three queries into the reply of POST /ask.
import { runQuery } from './queries.js';

const BUSY = 'Ask is busy right now. Please try again in a minute, or ask something simple like "What is the score?"';

// queries: from understand(), null if nothing understood the question.
// context: see runQuery.
export function answerQuestion(queries, context) {
  const as_of_seq = context.detail.last_seq;
  if (!queries) return { answer: BUSY, source: 'refused', as_of_seq };
  const parts = queries.map((query) => runQuery(query, context));
  const answered = parts.filter((part) => part.source !== 'refused').map((part) => part.source);
  return {
    answer: [...new Set(parts.map((part) => part.text))].join(' '),
    source: [...new Set(answered)].join(', ') || 'refused',
    as_of_seq,
  };
}
