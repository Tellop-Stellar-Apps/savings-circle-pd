/**
 * The example circle the page shows before the contract is published, and
 * inside Tellop's preview: fixed values, so it needs no network and no wallet.
 *
 * Four made-up members, 10 test XLM each in a round of a week. Round 1 paid
 * its pot to the first member; round 2 runs, two members have paid, and the
 * second member takes its pot. The wallets are example addresses that belong
 * to nobody. The page marks all of it as an example.
 */

import { STROOPS_PER_UNIT } from '../lib/stellar/network.ts';
import type { Circle } from '../lib/stellar/circle.ts';

const EXAMPLE_WALLETS = Object.freeze([
  'GAFQWCYLBMFQWCYLBMFQWCYLBMFQWCYLBMFQWCYLBMFQWCYLBMFQWYPX',
  'GALBMFQWCYLBMFQWCYLBMFQWCYLBMFQWCYLBMFQWCYLBMFQWCYLBMKWB',
  'GAQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCB5Q',
  'GAWCYLBMFQWCYLBMFQWCYLBMFQWCYLBMFQWCYLBMFQWCYLBMFQWCZPFN',
]);

/** The seconds of the example's clock: only the time left is shown, never a date. */
const EXAMPLE_NOW = 1_000_000;

/** The example: round 2 of 4, two of four payments in, a little over two days left. */
export const EXAMPLE_CIRCLE: Circle = Object.freeze({
  organizer: EXAMPLE_WALLETS[0],
  // The example moves no money, so it names no money contract of its own: the page never reads this field of it.
  moneyContract: '',
  contribution: BigInt(10) * STROOPS_PER_UNIT,
  memberCount: 4,
  roundDays: 7,
  stage: 'running',
  round: 2,
  roundEnds: EXAMPLE_NOW + 2 * 86_400 + 5 * 3_600,
  timeNow: EXAMPLE_NOW,
  members: Object.freeze([
    Object.freeze({ wallet: EXAMPLE_WALLETS[0], paid: true, takenBack: false }),
    Object.freeze({ wallet: EXAMPLE_WALLETS[1], paid: false, takenBack: false }),
    Object.freeze({ wallet: EXAMPLE_WALLETS[2], paid: true, takenBack: false }),
    Object.freeze({ wallet: EXAMPLE_WALLETS[3], paid: false, takenBack: false }),
  ]),
});
