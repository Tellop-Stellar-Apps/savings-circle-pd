/**
 * What the savings circle's working part asks of the network, and when. Plain
 * code with no React in it, so that a test can run it against the stand-in
 * network and count every request (`tests/circle-live.test.mjs`).
 * `circle-area.tsx` only joins it to the page's state.
 *
 * The rules it keeps (`AGENTS.md`, rule 3):
 *  - Before the circle is published, nothing is asked at all.
 *  - As the page loads, a published circle is read once. Loading again while
 *    that reading is underway asks nothing more: React puts a new page up
 *    twice while the app is built.
 *  - After a step went through, the circle is read once more. After a refusal
 *    by the contract, or a failure on the network after the wallet signed, it
 *    is read once more too: the page was behind.
 *  - Nothing is ever read on a timer. The person presses "Read again".
 */

import { doCircleCall, readCircle } from '../lib/stellar/circle.ts';
import type { CircleCall, CircleChange, CircleReading, CircleStep } from '../lib/stellar/circle.ts';

/** The two calls of `lib/stellar/circle.ts` that the working part makes. A test hands in its own. */
export type CircleCalls = {
  readonly readCircle: (contractId: string) => Promise<CircleReading>;
  readonly doCircleCall: (contractId: string, wallet: string, call: CircleCall, onStep: (step: CircleStep) => void) => Promise<CircleChange>;
};

const THE_LIBRARY: CircleCalls = Object.freeze({
  readCircle: (contractId: string) => readCircle(contractId),
  doCircleCall: (contractId: string, wallet: string, call: CircleCall, onStep: (step: CircleStep) => void) =>
    doCircleCall(contractId, wallet, call, onStep),
});

const UNEXPECTED_READING: CircleReading = Object.freeze({ ok: false, reason: 'unexpected-answer' });
const UNEXPECTED_CHANGE: CircleChange = Object.freeze({ ok: false, reason: 'unexpected-answer', hash: null });

/** What the page knows from its readings: the last answer (`null`: none yet), and whether a reading is underway. */
export type CircleNow = { readonly reading: CircleReading | null; readonly readingNow: boolean };

/** Before anything was read. */
export const NOTHING_READ: CircleNow = Object.freeze({ reading: null, readingNow: false });

/** Whether the circle is read once more after a step that ended with `answer`. */
export function readsAfter(answer: CircleChange): boolean {
  if (answer.ok) return true;
  // The contract said no, or the network did after the wallet signed: the page was behind.
  return answer.reason === 'call-refused' || answer.hash !== null;
}

/** One circle, followed for the page; see {@link followCircle}. */
export type CircleFollower = {
  /** As the page loads: one reading of a published circle. Before publishing, nothing. */
  readonly load: () => void;
  /** The person pressed "Read again": one reading, with the last circle left on screen meanwhile. */
  readonly readAgain: () => void;
  /**
   * Runs one step for `wallet`, the connected wallet, and answers how it
   * ended. Where {@link readsAfter} says so, the circle is then read once more.
   */
  readonly step: (wallet: string, call: CircleCall, onStep: (step: CircleStep) => void) => Promise<CircleChange>;
};

/**
 * Follows the circle at `contractId` (`null` before it is published) and hands
 * `show` what the page knows after each change. `calls` are the library's own
 * unless a test hands in others.
 */
export function followCircle(contractId: string | null, show: (now: CircleNow) => void, calls: CircleCalls = THE_LIBRARY): CircleFollower {
  let now = NOTHING_READ;
  /** How many readings were started: only the newest one's answer is shown. */
  let started = 0;
  /** How many readings have not answered yet. */
  let underway = 0;

  /** Reads the circle once; `keep` leaves the last answer on screen meanwhile. */
  const read = (keep: boolean) => {
    if (contractId === null) return;
    started += 1;
    underway += 1;
    const mine = started;
    now = { reading: keep ? now.reading : null, readingNow: true };
    show(now);
    void calls
      .readCircle(contractId)
      .catch(() => UNEXPECTED_READING)
      .then((answer) => {
        underway -= 1;
        if (mine !== started) return;
        now = { reading: answer, readingNow: false };
        show(now);
      });
  };

  return Object.freeze({
    load() {
      if (underway === 0) read(false);
    },
    readAgain() {
      read(now.reading !== null && now.reading.ok);
    },
    async step(wallet: string, call: CircleCall, onStep: (step: CircleStep) => void) {
      // No page offers a step before the circle is published.
      if (contractId === null) return UNEXPECTED_CHANGE;
      const answer = await calls.doCircleCall(contractId, wallet, call, onStep).catch(() => UNEXPECTED_CHANGE);
      if (readsAfter(answer)) read(true);
      return answer;
    },
  });
}
