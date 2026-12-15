/**
 * The app's calls to its `circle` contract (`contracts/circle/`): a savings
 * circle, the Turkish "altın günü". Wallets join, the organizer starts the
 * circle, every member pays the contribution in each round, and the whole pot
 * goes to one member, in the order they joined.
 *
 * Built on the three general calls of `contract.ts`, as `docs/stellar/contracts.md`
 * says ("Calling it from the page"):
 *
 *  - {@link readCircle}: the whole circle in one read, nothing signed: its
 *    rules, its stage, its round, the members in order and who has paid;
 *  - {@link prepareCircleCall}: one of the six changes ({@link CircleCall}),
 *    prepared for the connected wallet to sign;
 *  - {@link doCircleCall}: prepared, signed in the wallet (`signWithWallet`)
 *    and sent (`sendCall`), each step reported through `onStep` so the page can
 *    say what it waits for;
 *  - {@link sendSignedCircleCall}: sends what the wallet signed, and waits.
 *
 * Every answer is `{ ok: true, ... }` or `{ ok: false, reason, code? }`, where
 * `reason` is one of `STELLAR_PROBLEMS` and `code` is the contract's own number
 * when it said no (`call-refused`, 903 to 915: see `Error` in
 * `contracts/circle/src/lib.rs`). The network's answer is checked for its shape
 * before use. Amounts are whole stroops in a `bigint`.
 *
 * The contract's address comes from its record, through
 * `loadContractRecord('circle')` on the server; never written here.
 */

import { prepareCall, readContract, sendCall } from './contract.ts';
import type { ContractArgument } from './contract.ts';
import { signWithWallet } from './freighter.ts';
import { isRecord } from './http.ts';
import { STROOPS_PER_UNIT, isAccountAddress, isContractAddress } from './network.ts';
import type { Endpoints, StellarProblem } from './network.ts';

/** The contract's own limits (`contracts/circle/src/lib.rs`). An answer outside them is not this app's circle. */
export const CIRCLE_LIMITS = Object.freeze({
  fewestMembers: 2,
  mostMembers: 12,
  /** 1 test XLM, in stroops. */
  lowestContribution: STROOPS_PER_UNIT,
  /** 500 test XLM, in stroops. */
  highestContribution: BigInt(500) * STROOPS_PER_UNIT,
  shortestRoundDays: 1,
  longestRoundDays: 7,
});

/**
 * Where the circle is: wallets are `joining`; rounds are `running`; it is
 * `complete` once every member got the pot; it `ended` early when a round was
 * closed with a payment missing.
 */
export type CircleStage = 'joining' | 'running' | 'complete' | 'ended';

/** One member, in the list that is both the joining order and the payout order. */
export type CircleMember = {
  readonly wallet: string;
  /** Paid in the round that is running, or in the closed round once the circle ended early. */
  readonly paid: boolean;
  /** Took that payment back after the circle ended early. */
  readonly takenBack: boolean;
};

/** The whole circle, as the contract's `circle` call answers it. */
export type Circle = {
  /** The wallet that starts the circle. */
  readonly organizer: string;
  /** The contract of the money the circle moves. */
  readonly moneyContract: string;
  /** What each member pays in each round, in stroops. The pot is this times `memberCount`. */
  readonly contribution: bigint;
  /** How many members the circle takes. */
  readonly memberCount: number;
  /** How many days members have to pay in each round. */
  readonly roundDays: number;
  readonly stage: CircleStage;
  /** 0 while joining, then 1 to `memberCount`. The member whose turn it is: `members[round - 1]`. */
  readonly round: number;
  /** When the round's time is up, in seconds since 1970. 0 while joining. */
  readonly roundEnds: number;
  /** The network's own clock at this reading, in seconds since 1970. */
  readonly timeNow: number;
  /** In joining order, which is the payout order. */
  readonly members: readonly CircleMember[];
};

/** A call that did not go ahead, and why. `code` is the contract's own number when it refused. */
export type CircleProblem = { readonly ok: false; readonly reason: StellarProblem; readonly code?: number };

export type CircleReading = { readonly ok: true; readonly circle: Circle } | CircleProblem;

export type PreparedCircleCall = { readonly ok: true; readonly xdr: string } | CircleProblem;

/** How a change ended. `hash` is set when the change is, or may be, on the network. */
export type CircleChange =
  | { readonly ok: true; readonly hash: string }
  | (CircleProblem & { readonly hash: string | null });

/** The steps of a change, in order. */
export type CircleStep = 'preparing' | 'approving' | 'sending';

/**
 * The six changes, each with the contract's call and whether that call names
 * the wallet that makes it:
 *
 *  - `join`: the wallet takes the next free place;
 *  - `start`: the organizer starts round 1, once every place is taken;
 *  - `pay`: a member pays this round's contribution;
 *  - `payOut`: anyone sends a fully paid round's pot to the member whose turn it is;
 *  - `closeRound`: anyone ends the circle once the round's time is up and a payment is missing;
 *  - `takeBack`: after an early end, a member takes back what they paid in the closed round.
 */
const CALLS = Object.freeze({
  join: { name: 'join', namesWallet: true },
  start: { name: 'start', namesWallet: false },
  pay: { name: 'pay', namesWallet: true },
  payOut: { name: 'pay_out', namesWallet: false },
  closeRound: { name: 'close_round', namesWallet: false },
  takeBack: { name: 'take_back', namesWallet: true },
});

/** One of the six changes of {@link CALLS}. */
export type CircleCall = keyof typeof CALLS;

/* ------------------------------------------------------------------------ */
/* Reading                                                                  */
/* ------------------------------------------------------------------------ */

const UNEXPECTED: CircleProblem = Object.freeze({ ok: false, reason: 'unexpected-answer' });

/** The contract's names for its stages, and this library's. */
const STAGES: Readonly<Record<string, CircleStage>> = Object.freeze({
  Joining: 'joining',
  Running: 'running',
  Complete: 'complete',
  Ended: 'ended',
});

/** The latest moment a date can hold, in seconds: a later answer is no time at all. */
const MOST_SECONDS = BigInt(8_640_000_000_000);

function problemOf(answer: { readonly reason: StellarProblem; readonly code?: number }): CircleProblem {
  return answer.code === undefined ? { ok: false, reason: answer.reason } : { ok: false, reason: answer.reason, code: answer.code };
}

/** A struct as the SDK reads it: an object with exactly these keys. */
function struct(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (!isRecord(value) || Array.isArray(value)) return null;
  const own = Object.keys(value).sort();
  const wanted = [...keys].sort();
  return own.length === wanted.length && own.every((key, at) => key === wanted[at]) ? value : null;
}

/** A whole number from `least` to `most`, as the SDK reads a `u32`. */
function isCount(value: unknown, least: number, most: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most;
}

function isAddress(value: unknown): value is string {
  return isAccountAddress(value) || isContractAddress(value);
}

/** A time in seconds, as the SDK reads a `u64`, or `null`. */
function secondsFrom(value: unknown): number | null {
  return typeof value === 'bigint' && value >= BigInt(0) && value <= MOST_SECONDS ? Number(value) : null;
}

/** The contract's stage, which the SDK reads as a list holding its name. */
function stageFrom(value: unknown): CircleStage | null {
  if (!Array.isArray(value) || value.length !== 1 || typeof value[0] !== 'string') return null;
  return Object.hasOwn(STAGES, value[0]) ? STAGES[value[0]] : null;
}

function memberFrom(value: unknown): CircleMember | null {
  const member = struct(value, ['wallet', 'paid', 'taken_back']);
  if (member === null || !isAddress(member.wallet)) return null;
  if (typeof member.paid !== 'boolean' || typeof member.taken_back !== 'boolean') return null;
  return Object.freeze({ wallet: member.wallet, paid: member.paid, takenBack: member.taken_back });
}

/**
 * The circle from the `circle` call's answer, or `null` when the answer is not
 * one this app's contract gives: a wrong shape, a value outside the contract's
 * limits, or a state the contract never reaches.
 */
export function circleFromAnswer(value: unknown): Circle | null {
  const answer = struct(value, [
    'organizer',
    'money_contract',
    'contribution',
    'member_count',
    'round_days',
    'stage',
    'round',
    'round_ends',
    'time_now',
    'members',
  ]);
  if (answer === null) return null;
  const { organizer, money_contract: moneyContract, contribution, member_count: memberCount, round_days: roundDays } = answer;
  if (!isAddress(organizer) || !isContractAddress(moneyContract)) return null;
  if (typeof contribution !== 'bigint') return null;
  if (contribution < CIRCLE_LIMITS.lowestContribution || contribution > CIRCLE_LIMITS.highestContribution) return null;
  if (!isCount(memberCount, CIRCLE_LIMITS.fewestMembers, CIRCLE_LIMITS.mostMembers)) return null;
  if (!isCount(roundDays, CIRCLE_LIMITS.shortestRoundDays, CIRCLE_LIMITS.longestRoundDays)) return null;

  const stage = stageFrom(answer.stage);
  const roundEnds = secondsFrom(answer.round_ends);
  const timeNow = secondsFrom(answer.time_now);
  const { round } = answer;
  if (stage === null || roundEnds === null || timeNow === null || !isCount(round, 0, memberCount)) return null;
  if (!Array.isArray(answer.members) || answer.members.length > memberCount) return null;
  const members: CircleMember[] = [];
  for (const item of answer.members) {
    const member = memberFrom(item);
    if (member === null) return null;
    members.push(member);
  }

  // What the contract always keeps true.
  if (stage === 'joining') {
    // Nothing is paid and no round runs before the start.
    if (round !== 0 || roundEnds !== 0 || members.some((member) => member.paid)) return null;
  } else if (round === 0 || members.length !== memberCount) {
    // A started circle is full, and its rounds count from 1.
    return null;
  }
  // A payment is taken back only after an early end, and only by a member who paid.
  if (members.some((member) => member.takenBack && !(stage === 'ended' && member.paid))) return null;

  return Object.freeze({
    organizer,
    moneyContract,
    contribution,
    memberCount,
    roundDays,
    stage,
    round,
    roundEnds,
    timeNow,
    members: Object.freeze(members),
  });
}

/** The whole circle: one read, nothing signed. */
export async function readCircle(contractId: string, endpoints?: Endpoints): Promise<CircleReading> {
  const reading = await readContract(contractId, 'circle', [], endpoints);
  if (!reading.ok) return problemOf(reading);
  const circle = circleFromAnswer(reading.value);
  return circle === null ? UNEXPECTED : { ok: true, circle };
}

/* ------------------------------------------------------------------------ */
/* Changing                                                                 */
/* ------------------------------------------------------------------------ */

/**
 * One of the six changes, prepared for `wallet` (`G...`) to sign. The network
 * tries the call first, so the contract's refusal comes back here with its
 * number, before the person signs anything. `start` from a wallet that is not
 * the organizer is `needs-another-signature`.
 */
export async function prepareCircleCall(
  contractId: string,
  wallet: string,
  call: CircleCall,
  endpoints?: Endpoints,
): Promise<PreparedCircleCall> {
  if (!Object.hasOwn(CALLS, call)) return { ok: false, reason: 'no-such-call' };
  const { name, namesWallet } = CALLS[call];
  const args: ContractArgument[] = namesWallet ? [{ type: 'address', value: wallet }] : [];
  const prepared = await prepareCall(contractId, name, args, wallet, endpoints);
  return prepared.ok ? { ok: true, xdr: prepared.xdr } : problemOf(prepared);
}

/**
 * Sends what the wallet signed and waits a bounded time. A change that may
 * still go through is `still-pending` with its `hash`; one refused on the
 * network keeps its `hash` too (it is on the explorer). One the network never
 * took has none.
 */
export async function sendSignedCircleCall(signedXdr: string, endpoints?: Endpoints): Promise<CircleChange> {
  const sent = await sendCall(signedXdr, endpoints);
  if (sent.ok) return { ok: true, hash: sent.hash };
  const hash = sent.hash ?? null;
  if (sent.status === 'pending') return { ok: false, reason: 'still-pending', hash };
  return { ...problemOf(sent), hash: sent.status === 'failed' ? hash : null };
}

const NO_STEPS = (): void => {};

/** One of the six changes from start to end: prepared, signed in `wallet`, sent. `onStep` hears each step as it begins. */
export async function doCircleCall(
  contractId: string,
  wallet: string,
  call: CircleCall,
  onStep: (step: CircleStep) => void = NO_STEPS,
  endpoints?: Endpoints,
): Promise<CircleChange> {
  onStep('preparing');
  const prepared = await prepareCircleCall(contractId, wallet, call, endpoints);
  if (!prepared.ok) return { ...prepared, hash: null };
  onStep('approving');
  const signed = await signWithWallet(prepared.xdr, wallet);
  if (!signed.ok) return { ok: false, reason: signed.reason, hash: null };
  onStep('sending');
  return sendSignedCircleCall(signed.signedXdr, endpoints);
}
