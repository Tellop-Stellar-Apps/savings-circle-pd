/**
 * What the savings circle's page shows, decided from what it knows. Pure: no
 * network, no wallet, no words. `circle-words.ts` turns these answers into
 * words, and `circle-screen.tsx` draws them.
 *
 * Everything here is worked out from one reading of the contract
 * (`lib/stellar/circle.ts`), never kept in the contract and never counted on a
 * clock of the page's own: "the round's time is up" is the contract's own
 * test, made with the network's clock at the reading.
 */

import type { Circle, CircleCall, CircleMember, CircleProblem, CircleReading } from '../lib/stellar/circle.ts';

/* ------------------------------------------------------------------------ */
/* The circle, as far as the page knows it                                  */
/* ------------------------------------------------------------------------ */

/** What the page knows of the circle. */
export type CircleState =
  /** The contract is not published yet: the page shows the example and what to fill in. */
  | { readonly kind: 'not-published' }
  /** Published, and the one reading is underway. */
  | { readonly kind: 'reading' }
  /** Published once, and not on the test network now: the test network was cleared. */
  | { readonly kind: 'gone' }
  /** Published with money other than test XLM, so no amount on this page would be true. */
  | { readonly kind: 'other-money' }
  /** The reading did not go through, for a reason the kit has words for. */
  | { readonly kind: 'problem'; readonly problem: CircleProblem }
  | { readonly kind: 'shown'; readonly circle: Circle };

/**
 * The circle's state from the contract's record (`published`), the last
 * reading (`null`: none yet) and the kit's own address of test XLM.
 */
export function circleState(published: boolean, reading: CircleReading | null, testMoneyContract: string): CircleState {
  if (!published) return { kind: 'not-published' };
  if (reading === null) return { kind: 'reading' };
  if (!reading.ok) return reading.reason === 'contract-not-found' ? { kind: 'gone' } : { kind: 'problem', problem: reading };
  if (reading.circle.moneyContract !== testMoneyContract) return { kind: 'other-money' };
  return { kind: 'shown', circle: reading.circle };
}

/** The whole pot of one round: every member's contribution. */
export function potOf(circle: Circle): bigint {
  return circle.contribution * BigInt(circle.memberCount);
}

/** How many places nobody has taken yet. */
export function freePlaces(circle: Circle): number {
  return circle.memberCount - circle.members.length;
}

/** How many members have paid in the round that is running (or in the closed round). */
export function paidCount(circle: Circle): number {
  return circle.members.filter((member) => member.paid).length;
}

/** Whether every member has paid in the round that is running. */
export function everyonePaid(circle: Circle): boolean {
  return circle.stage === 'running' && circle.members.every((member) => member.paid);
}

/** Whether the running round's time is up: the contract's own test, with the network's clock at the reading. */
export function timeIsUp(circle: Circle): boolean {
  return circle.stage === 'running' && circle.timeNow >= circle.roundEnds;
}

/** The member who takes the running round's pot, or `null` when no round runs. */
export function turnOf(circle: Circle): CircleMember | null {
  return circle.stage === 'running' ? (circle.members[circle.round - 1] ?? null) : null;
}

/** `wallet`'s place in the order, counted from 1, or `null` when it has none. */
export function placeOf(circle: Circle, wallet: string): number | null {
  const at = circle.members.findIndex((member) => member.wallet === wallet);
  return at === -1 ? null : at + 1;
}

/** How long the running round still has, rounded up so that the page never promises more time than there is left to see. */
export type TimeLeft =
  | { readonly kind: 'over' }
  | { readonly kind: 'under-an-hour' }
  /** 2 to 48. */
  | { readonly kind: 'hours'; readonly count: number }
  /** 3 or more. */
  | { readonly kind: 'days'; readonly count: number };

const HOUR = 3_600;
const DAY = 86_400;

/** The time the running round has left at the reading, or `null` when no round runs. */
export function timeLeft(circle: Circle): TimeLeft | null {
  if (circle.stage !== 'running') return null;
  const seconds = circle.roundEnds - circle.timeNow;
  if (seconds <= 0) return { kind: 'over' };
  if (seconds <= HOUR) return { kind: 'under-an-hour' };
  if (seconds <= 48 * HOUR) return { kind: 'hours', count: Math.ceil(seconds / HOUR) };
  return { kind: 'days', count: Math.ceil(seconds / DAY) };
}

/* ------------------------------------------------------------------------ */
/* The members, in order                                                    */
/* ------------------------------------------------------------------------ */

/** What the list says about one member. */
export type MemberMark =
  /** Takes the pot of the round that is running. */
  | 'turn'
  /** Took the pot in an earlier round. */
  | 'got-pot'
  | 'paid'
  | 'not-paid'
  /** After an early end: paid in the closed round and took that payment back. */
  | 'took-back'
  /** After an early end: paid in the closed round and has not taken it back yet. */
  | 'can-take-back'
  /** After an early end: did not pay in the closed round. */
  | 'did-not-pay';

/** One place in the list: a member, or a place that is still free (`wallet` is `null`). */
export type MemberRow = {
  /** Counted from 1: the joining order, which is the payout order. */
  readonly place: number;
  readonly wallet: string | null;
  /** The connected wallet's own place. */
  readonly you: boolean;
  readonly organizer: boolean;
  readonly marks: readonly MemberMark[];
};

function marksOf(circle: Circle, member: CircleMember, place: number): readonly MemberMark[] {
  switch (circle.stage) {
    case 'joining':
      return [];
    case 'complete':
      return ['got-pot'];
    case 'running': {
      const order: MemberMark[] = place < circle.round ? ['got-pot'] : place === circle.round ? ['turn'] : [];
      return [...order, member.paid ? 'paid' : 'not-paid'];
    }
    case 'ended': {
      const order: MemberMark[] = place < circle.round ? ['got-pot'] : [];
      return [...order, !member.paid ? 'did-not-pay' : member.takenBack ? 'took-back' : 'can-take-back'];
    }
  }
}

/** Every place of the circle in order, the free ones last. `wallet` is the connected wallet, or `null`. */
export function memberRows(circle: Circle, wallet: string | null): readonly MemberRow[] {
  const rows: MemberRow[] = circle.members.map((member, at) => ({
    place: at + 1,
    wallet: member.wallet,
    you: wallet !== null && member.wallet === wallet,
    organizer: member.wallet === circle.organizer,
    marks: marksOf(circle, member, at + 1),
  }));
  for (let place = circle.members.length + 1; place <= circle.memberCount; place += 1) {
    rows.push({ place, wallet: null, you: false, organizer: false, marks: [] });
  }
  return rows;
}

/* ------------------------------------------------------------------------ */
/* The ring of seats                                                        */
/* ------------------------------------------------------------------------ */

/** One seat of the ring: a place in the order, and how the ring draws it. */
export type Seat = {
  /** Counted from 1, as in the list of members. */
  readonly place: number;
  /** Nobody has taken this place yet. */
  readonly free: boolean;
  /**
   * The seat is drawn in gold: its member paid in the round that is running;
   * after an early end, paid in the closed round and has not taken that
   * payment back; in a complete circle, every member (each took the pot once).
   */
  readonly filled: boolean;
  /** Takes the pot of the round that is running: the seat that is lit. */
  readonly turn: boolean;
  /** The connected wallet's own seat. */
  readonly you: boolean;
};

/** How a place is drawn as a seat, from what the list says about it. */
function seatOf(circle: Circle, row: MemberRow): Seat {
  const filled = row.marks.includes('paid') || row.marks.includes('can-take-back') || (circle.stage === 'complete' && row.marks.includes('got-pot'));
  return { place: row.place, free: row.wallet === null, filled, turn: row.marks.includes('turn'), you: row.you };
}

/** Every place of the circle as a seat of the ring, in order. `wallet` is the connected wallet, or `null`. */
export function seatsOf(circle: Circle, wallet: string | null): readonly Seat[] {
  return memberRows(circle, wallet).map((row) => seatOf(circle, row));
}

/** A look of a seat that the key under the ring explains. */
export type SeatLook = 'paid' | 'not-paid' | 'turn' | 'free';

/**
 * The looks the key under the ring explains for `circle`, in order, and only
 * those that one of its `seats` has now. While members join, that is the free
 * place. While a round runs: gold is a payment, hollow is none yet, and the
 * lit seat takes the pot. A circle that is complete or ended early gets no
 * key: there gold means something else, and the list of members says it in
 * words.
 */
export function ringKeyOf(circle: Circle, seats: readonly Seat[]): readonly SeatLook[] {
  if (circle.stage === 'joining') return seats.some((seat) => seat.free) ? ['free'] : [];
  if (circle.stage !== 'running') return [];
  const looks: SeatLook[] = [];
  if (seats.some((seat) => seat.filled)) looks.push('paid');
  if (seats.some((seat) => !seat.filled && !seat.free)) looks.push('not-paid');
  if (seats.some((seat) => seat.turn)) looks.push('turn');
  return looks;
}

/* ------------------------------------------------------------------------ */
/* What the connected wallet may do                                         */
/* ------------------------------------------------------------------------ */

/** The one sentence the connected wallet reads about its own part. */
export type YourLine =
  | 'not-published'
  | 'reading'
  /** The reading did not go through; reading again may help. */
  | 'unreadable'
  /** The circle is not on the test network any more: the network was cleared. */
  | 'gone'
  /** The circle moves other money than test XLM, so the page does not show it. */
  | 'other-money'
  /** A place is free and this wallet has none. */
  | 'can-join'
  /** This wallet has a place, and places are still free. */
  | 'joined'
  /** Every place is taken and this wallet is the organizer. */
  | 'can-start'
  /** Every place is taken; this wallet has a place and waits for the organizer. */
  | 'wait-start'
  /** Every place is taken and this wallet has none. */
  | 'full-no-place'
  /** A round runs and this member has not paid in it. */
  | 'pay'
  /** A round runs and this member has paid in it. */
  | 'paid'
  /** A round runs and this wallet has no place. */
  | 'not-member'
  /** Every member has paid: the pot can go out. */
  | 'pot-ready'
  | 'complete'
  /** The circle ended early and this member can take a payment back. */
  | 'take-back'
  /** The circle ended early and this member took the payment back. */
  | 'took-back'
  /** The circle ended early and this wallet has nothing to take back. */
  | 'nothing-back';

/** A sentence more, under the first. */
export type YourNote =
  /** The organizer, while places are still free: starting comes later. */
  | 'start-later'
  /** This member's payment is due, and the wallet holds less test XLM than the contribution: Pay would only be refused. */
  | 'too-little'
  /** The round's time is up, and this member can still pay until someone ends the circle. */
  | 'late'
  /** The round's time is up with a payment missing: anyone may end the circle. */
  | 'can-end';

/** The connected wallet's part: what it reads, and exactly the buttons it may use. */
export type YourPart = {
  readonly line: YourLine;
  readonly notes: readonly YourNote[];
  /** The buttons to draw, in order. A call that the contract would refuse for this wallet is never here. */
  readonly actions: readonly CircleCall[];
  /** This wallet's place, counted from 1; the next free place for a wallet that may join; else `null`. */
  readonly place: number | null;
  /** Whether the pot that is ready goes to this wallet itself. */
  readonly takesPot: boolean;
};

function part(line: YourLine, more: Partial<Omit<YourPart, 'line'>> = {}): YourPart {
  return { line, notes: more.notes ?? [], actions: more.actions ?? [], place: more.place ?? null, takesPot: more.takesPot ?? false };
}

/**
 * What `wallet`, the connected wallet, reads and may press, for the circle as
 * the page knows it. `holds` is the wallet's test XLM in its smallest units,
 * or `null` when the page does not know it.
 */
export function yourPart(state: CircleState, wallet: string, holds: bigint | null = null): YourPart {
  if (state.kind === 'not-published') return part('not-published');
  if (state.kind === 'reading') return part('reading');
  if (state.kind === 'gone') return part('gone');
  if (state.kind === 'other-money') return part('other-money');
  if (state.kind !== 'shown') return part('unreadable');
  const { circle } = state;
  const place = placeOf(circle, wallet);
  const organizer = circle.organizer === wallet;

  switch (circle.stage) {
    case 'joining': {
      if (freePlaces(circle) > 0) {
        const notes: YourNote[] = organizer ? ['start-later'] : [];
        if (place === null) return part('can-join', { actions: ['join'], notes, place: circle.members.length + 1 });
        return part('joined', { notes, place });
      }
      if (organizer) return part('can-start', { actions: ['start'], place });
      return place === null ? part('full-no-place') : part('wait-start', { place });
    }
    case 'running': {
      if (everyonePaid(circle)) {
        return part('pot-ready', { actions: ['payOut'], place, takesPot: turnOf(circle)?.wallet === wallet });
      }
      const late = timeIsUp(circle);
      const member = place === null ? null : circle.members[place - 1];
      const owes = member !== null && member !== undefined && !member.paid;
      // The contract's own test: it refuses a payment from a wallet that holds less than the contribution.
      const tooLittle = owes && holds !== null && holds < circle.contribution;
      const actions: CircleCall[] = [...(owes && !tooLittle ? (['pay'] as const) : []), ...(late ? (['closeRound'] as const) : [])];
      const notes: YourNote[] = [
        ...(tooLittle ? (['too-little'] as const) : []),
        ...(owes && late ? (['late'] as const) : []),
        ...(late ? (['can-end'] as const) : []),
      ];
      return part(place === null ? 'not-member' : owes ? 'pay' : 'paid', { actions, notes, place });
    }
    case 'complete':
      return part('complete', { place });
    case 'ended': {
      const member = place === null ? undefined : circle.members[place - 1];
      if (member === undefined || !member.paid) return part('nothing-back', { place });
      return member.takenBack ? part('took-back', { place }) : part('take-back', { actions: ['takeBack'], place });
    }
  }
}
