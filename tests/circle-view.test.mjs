/**
 * What the savings circle's page decides to show, and the words it says it
 * in: `app/circle-view.ts` and `app/circle-words.ts`, called and checked.
 *
 * Held here: the page shows a circle only for a published contract that
 * answered and moves test XLM; "the round's time is up" is the contract's own
 * test on the network's clock, exactly on the moment and one second on each
 * side; the time left is rounded up; the list marks each member by the stage
 * the circle is in; the connected wallet is offered exactly the steps the
 * contract would take from it, in every stage; and each number the contract
 * refuses with has its own words in English and in Turkish.
 *
 * Every circle here is built with the calls library's own reader
 * (`circleFromAnswer`), from the plain shape the network's answer has, so a
 * state the contract never reaches cannot be tested by mistake. Nothing here
 * reaches the network.
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

import { EXAMPLE_CIRCLE } from '../app/circle-example.ts';
import {
  circleState,
  everyonePaid,
  freePlaces,
  memberRows,
  paidCount,
  placeOf,
  potOf,
  timeIsUp,
  timeLeft,
  turnOf,
  yourPart,
} from '../app/circle-view.ts';
import { ringKeyOf, seatsOf } from '../app/circle-view.ts';
import {
  actionWords,
  daysWords,
  doneWords,
  markWords,
  refusalWords,
  shortAddress,
  testMoneyWords,
  timeLeftWords,
  yourLineWords,
  yourNoteWords,
} from '../app/circle-words.ts';
import { problemWords } from '../app/stellar-problems.ts';
import { MESSAGES, t } from '../lib/i18n/index.js';
import { circleFromAnswer } from '../lib/stellar/circle.ts';
import { TEST_MONEY_CONTRACT } from '../lib/stellar/deployment.ts';

import { CONTRACT_ID, testAccount } from './fixtures/stellar/fake-network.mjs';

const LANGUAGES = ['en', 'tr'];

/** Four wallets in joining order, and one with no place. */
const [ADA, BORA, CAN, DENIZ, OUTSIDER] = [11, 12, 13, 14, 15].map((fill) => testAccount(fill).publicKey());

const XLM = BigInt(10_000_000);
const START = 1_800_000_000;
const DAY = 86_400;

/**
 * A circle as the page reads it. `paid` and `back` name the wallets that paid
 * and that took the payment back; the organizer is the first member unless told.
 */
function circle({ stage = 'Running', round = 1, wallets = [ADA, BORA, CAN], count = wallets.length, paid = [], back = [], now = START, ends = START + DAY, organizer = ADA, money = TEST_MONEY_CONTRACT } = {}) {
  const joining = stage === 'Joining';
  const read = circleFromAnswer({
    organizer,
    money_contract: money,
    contribution: BigInt(10) * XLM,
    member_count: count,
    round_days: 1,
    stage: [stage],
    round: joining ? 0 : round,
    round_ends: BigInt(joining ? 0 : ends),
    time_now: BigInt(now),
    members: wallets.map((wallet) => ({ wallet, paid: paid.includes(wallet), taken_back: back.includes(wallet) })),
  });
  assert.notEqual(read, null, 'this is not a circle the contract can answer');
  return read;
}

const shown = (value) => ({ kind: 'shown', circle: value });

/* ------------------------------------------------------------------------ */
/* The circle, as far as the page knows it                                  */
/* ------------------------------------------------------------------------ */

test('a circle is shown only for a published contract that answered and moves test XLM', () => {
  const reading = { ok: true, circle: circle() };
  assert.deepEqual(circleState(false, null, TEST_MONEY_CONTRACT), { kind: 'not-published' });
  assert.deepEqual(circleState(false, reading, TEST_MONEY_CONTRACT), { kind: 'not-published' }, 'a reading never counts without a record');
  assert.deepEqual(circleState(true, null, TEST_MONEY_CONTRACT), { kind: 'reading' });
  assert.deepEqual(circleState(true, reading, TEST_MONEY_CONTRACT), { kind: 'shown', circle: reading.circle });
  // A cleared test network is its own state; every other reason keeps the kit's words.
  assert.deepEqual(circleState(true, { ok: false, reason: 'contract-not-found' }, TEST_MONEY_CONTRACT), { kind: 'gone' });
  for (const reason of ['unreachable', 'busy', 'contract-archived', 'unexpected-answer', 'no-such-call']) {
    assert.deepEqual(circleState(true, { ok: false, reason }, TEST_MONEY_CONTRACT), { kind: 'problem', problem: { ok: false, reason } }, reason);
  }
  // Published with other money: no amount on the page would be test XLM.
  const other = { ok: true, circle: circle({ money: CONTRACT_ID }) };
  assert.deepEqual(circleState(true, other, TEST_MONEY_CONTRACT), { kind: 'other-money' });
});

test('the pot is every member’s contribution, and the places count from the members', () => {
  const three = circle({ stage: 'Joining', wallets: [ADA], count: 3 });
  assert.equal(potOf(three), BigInt(30) * XLM);
  assert.equal(freePlaces(three), 2);
  assert.equal(freePlaces(circle({ stage: 'Joining', wallets: [ADA, BORA, CAN] })), 0);
  assert.equal(potOf(circle({ wallets: [ADA, BORA], count: 2 })), BigInt(20) * XLM);
  assert.equal(placeOf(three, ADA), 1);
  assert.equal(placeOf(three, OUTSIDER), null);
  assert.equal(placeOf(circle(), CAN), 3);
});

test('whose turn it is follows the round, and only while a round runs', () => {
  assert.equal(turnOf(circle({ round: 1 })).wallet, ADA);
  assert.equal(turnOf(circle({ round: 2 })).wallet, BORA);
  assert.equal(turnOf(circle({ round: 3 })).wallet, CAN);
  assert.equal(turnOf(circle({ stage: 'Joining' })), null);
  assert.equal(turnOf(circle({ stage: 'Complete', round: 3 })), null);
  assert.equal(turnOf(circle({ stage: 'Ended', round: 2 })), null);
});

test('everyone has paid only when no payment is missing in a running round', () => {
  assert.equal(everyonePaid(circle({ paid: [ADA, BORA] })), false);
  assert.equal(everyonePaid(circle({ paid: [ADA, BORA, CAN] })), true);
  assert.equal(everyonePaid(circle({ paid: [] })), false);
  assert.equal(paidCount(circle({ paid: [ADA, CAN] })), 2);
  // An ended circle keeps its closed round's payments, and is not a round to pay out.
  assert.equal(everyonePaid(circle({ stage: 'Ended', paid: [ADA, BORA] })), false);
});

test('the round’s time is up exactly from the moment the contract says so', () => {
  const ends = START + DAY;
  assert.equal(timeIsUp(circle({ now: ends - 1, ends })), false);
  assert.equal(timeIsUp(circle({ now: ends, ends })), true);
  assert.equal(timeIsUp(circle({ now: ends + 1, ends })), true);
  // No round runs before the start or after the end, whatever the clock says.
  assert.equal(timeIsUp(circle({ stage: 'Joining', now: ends + 1 })), false);
  assert.equal(timeIsUp(circle({ stage: 'Complete', round: 3, now: ends + 1, ends })), false);
  assert.equal(timeIsUp(circle({ stage: 'Ended', now: ends + 1, ends })), false);
});

test('the time left is rounded up, in hours up to two days and in days after', () => {
  const left = (seconds) => timeLeft(circle({ now: START, ends: START + seconds }));
  assert.deepEqual(left(-1), { kind: 'over' });
  assert.deepEqual(left(0), { kind: 'over' });
  assert.deepEqual(left(1), { kind: 'under-an-hour' });
  assert.deepEqual(left(3_600), { kind: 'under-an-hour' });
  assert.deepEqual(left(3_601), { kind: 'hours', count: 2 });
  assert.deepEqual(left(7_200), { kind: 'hours', count: 2 });
  assert.deepEqual(left(7_201), { kind: 'hours', count: 3 });
  assert.deepEqual(left(48 * 3_600), { kind: 'hours', count: 48 });
  assert.deepEqual(left(48 * 3_600 + 1), { kind: 'days', count: 3 });
  assert.deepEqual(left(7 * DAY), { kind: 'days', count: 7 });
  assert.equal(timeLeft(circle({ stage: 'Joining' })), null);
  assert.equal(timeLeft(circle({ stage: 'Complete', round: 3 })), null);
});

/* ------------------------------------------------------------------------ */
/* The members, in order                                                    */
/* ------------------------------------------------------------------------ */

test('the list keeps the joining order, shows each free place, and marks the connected wallet and the organizer', () => {
  const rows = memberRows(circle({ stage: 'Joining', wallets: [ADA, BORA], count: 4 }), BORA);
  assert.deepEqual(
    rows.map((row) => [row.place, row.wallet, row.you, row.organizer]),
    [
      [1, ADA, false, true],
      [2, BORA, true, false],
      [3, null, false, false],
      [4, null, false, false],
    ],
  );
  assert.ok(rows.every((row) => row.marks.length === 0), 'nobody pays or takes a pot while members join');
  assert.ok(memberRows(circle(), null).every((row) => !row.you), 'with no wallet connected, no place is marked as yours');
});

test('a running round marks who took a pot, whose turn it is, and who has paid', () => {
  const rows = memberRows(circle({ round: 2, paid: [ADA, CAN] }), null);
  assert.deepEqual(rows.map((row) => row.marks), [['got-pot', 'paid'], ['turn', 'not-paid'], ['paid']]);
  assert.deepEqual(memberRows(circle({ round: 1 }), null).map((row) => row.marks), [['turn', 'not-paid'], ['not-paid'], ['not-paid']]);
});

test('a complete circle marks every member as paid out, and an ended one who can take a payment back', () => {
  assert.deepEqual(memberRows(circle({ stage: 'Complete', round: 3 }), null).map((row) => row.marks), [['got-pot'], ['got-pot'], ['got-pot']]);
  const ended = memberRows(circle({ stage: 'Ended', round: 2, paid: [ADA, BORA], back: [ADA] }), null);
  assert.deepEqual(ended.map((row) => row.marks), [['got-pot', 'took-back'], ['can-take-back'], ['did-not-pay']]);
});

/* ------------------------------------------------------------------------ */
/* The ring of seats                                                        */
/* ------------------------------------------------------------------------ */

/** A seat as a short word list: its place, then what is true of it. */
const seatWords = (seat) => [seat.place, ...['free', 'filled', 'turn', 'you'].filter((mark) => seat[mark])];

test('the ring has one seat for each place, in the list’s order, free places last', () => {
  const joining = circle({ stage: 'Joining', wallets: [ADA, BORA], count: 4 });
  assert.deepEqual(seatsOf(joining, BORA).map(seatWords), [[1], [2, 'you'], [3, 'free'], [4, 'free']]);
  assert.deepEqual(seatsOf(joining, BORA).map((seat) => seat.place), memberRows(joining, BORA).map((row) => row.place));
  assert.ok(seatsOf(joining, null).every((seat) => !seat.you), 'with no wallet connected, no seat is the reader’s own');
  assert.ok(seatsOf(joining, OUTSIDER).every((seat) => !seat.you), 'a wallet with no place has no seat');
});

test('a seat is gold exactly while its payment is in the pot, and lit only for the turn of a running round', () => {
  // Running: gold for each member who paid in this round; the member whose turn it is is lit, paid or not.
  assert.deepEqual(seatsOf(circle({ round: 2, paid: [ADA, CAN] }), null).map(seatWords), [[1, 'filled'], [2, 'turn'], [3, 'filled']]);
  assert.deepEqual(seatsOf(circle({ round: 2, paid: [BORA] }), BORA).map(seatWords), [[1], [2, 'filled', 'turn', 'you'], [3]]);
  assert.deepEqual(seatsOf(circle({ round: 1 }), null).map(seatWords), [[1, 'turn'], [2], [3]]);
  // Everyone paid: every seat gold, one of them lit.
  assert.deepEqual(seatsOf(circle({ round: 3, paid: [ADA, BORA, CAN] }), null).map(seatWords), [[1, 'filled'], [2, 'filled'], [3, 'filled', 'turn']]);
  // While members join nobody has paid and nobody is lit.
  assert.ok(seatsOf(circle({ stage: 'Joining' }), null).every((seat) => !seat.filled && !seat.turn && !seat.free));
  // After an early end: gold only for a payment that is still inside; a payment taken back and no payment are both hollow. Nobody is lit.
  const ended = circle({ stage: 'Ended', round: 2, paid: [ADA, BORA], back: [ADA] });
  assert.deepEqual(seatsOf(ended, null).map(seatWords), [[1], [2, 'filled'], [3]]);
  // A complete circle: every member took the pot once, so every seat is gold, and nobody is lit.
  assert.deepEqual(seatsOf(circle({ stage: 'Complete', round: 3 }), null).map(seatWords), [[1, 'filled'], [2, 'filled'], [3, 'filled']]);
  // The example: the first and third members have paid, the second takes the pot.
  assert.deepEqual(seatsOf(EXAMPLE_CIRCLE, null).map(seatWords), [[1, 'filled'], [2, 'turn'], [3, 'filled'], [4]]);
});

test('the key under the ring explains only the looks its seats have now, and nothing once gold means something else', () => {
  const key = (value) => ringKeyOf(value, seatsOf(value, null));
  // While members join: the free place, for as long as one is left.
  assert.deepEqual(key(circle({ stage: 'Joining', wallets: [ADA, BORA], count: 4 })), ['free']);
  assert.deepEqual(key(circle({ stage: 'Joining' })), []);
  // A running round: a payment, no payment yet, and the seat that takes the pot; each only while a seat looks so.
  assert.deepEqual(key(circle({ round: 2, paid: [ADA] })), ['paid', 'not-paid', 'turn']);
  assert.deepEqual(key(circle({ round: 1 })), ['not-paid', 'turn']);
  assert.deepEqual(key(circle({ round: 3, paid: [ADA, BORA, CAN] })), ['paid', 'turn']);
  assert.deepEqual(key(EXAMPLE_CIRCLE), ['paid', 'not-paid', 'turn']);
  // Complete, and ended early: gold is not "paid in this round" there, so the key says nothing.
  assert.deepEqual(key(circle({ stage: 'Complete', round: 3 })), []);
  assert.deepEqual(key(circle({ stage: 'Ended', round: 2, paid: [ADA, BORA], back: [ADA] })), []);
});

test('the example is a circle the contract could answer: round 2 of 4, two payments in, time left', () => {
  assert.equal(EXAMPLE_CIRCLE.stage, 'running');
  assert.equal(EXAMPLE_CIRCLE.members.length, EXAMPLE_CIRCLE.memberCount);
  assert.equal(new Set(EXAMPLE_CIRCLE.members.map((member) => member.wallet)).size, 4);
  assert.equal(turnOf(EXAMPLE_CIRCLE).wallet, EXAMPLE_CIRCLE.members[1].wallet);
  assert.equal(paidCount(EXAMPLE_CIRCLE), 2);
  assert.equal(timeIsUp(EXAMPLE_CIRCLE), false);
  assert.deepEqual(timeLeft(EXAMPLE_CIRCLE), { kind: 'days', count: 3 });
  assert.equal(potOf(EXAMPLE_CIRCLE), BigInt(40) * XLM);
});

/* ------------------------------------------------------------------------ */
/* What the connected wallet may do                                         */
/* ------------------------------------------------------------------------ */

/** The line, the notes and the buttons for `wallet` on `value`. */
function partOf(value, wallet) {
  const view = yourPart(shown(value), wallet);
  return [view.line, view.notes, view.actions];
}

test('before a circle can be read, the connected wallet is offered nothing', () => {
  for (const [state, line] of [
    [{ kind: 'not-published' }, 'not-published'],
    [{ kind: 'reading' }, 'reading'],
    // A cleared test network and a circle with other money each say what they are: waiting changes neither.
    [{ kind: 'gone' }, 'gone'],
    [{ kind: 'other-money' }, 'other-money'],
    [{ kind: 'problem', problem: { ok: false, reason: 'busy' } }, 'unreadable'],
  ]) {
    const view = yourPart(state, ADA);
    assert.equal(view.line, line);
    assert.deepEqual(view.actions, [], state.kind);
  }
});

test('while members join: only a wallet with no place may join, and it is told which place it takes', () => {
  const open = circle({ stage: 'Joining', wallets: [ADA, BORA], count: 3 });
  assert.deepEqual(partOf(open, OUTSIDER), ['can-join', [], ['join']]);
  assert.equal(yourPart(shown(open), OUTSIDER).place, 3);
  assert.deepEqual(partOf(open, BORA), ['joined', [], []]);
  assert.equal(yourPart(shown(open), BORA).place, 2);
  // The organizer joins like anyone else, and cannot start while a place is free.
  assert.deepEqual(partOf(open, ADA), ['joined', ['start-later'], []]);
  const organizerOutside = circle({ stage: 'Joining', wallets: [BORA], count: 2, organizer: ADA });
  assert.deepEqual(partOf(organizerOutside, ADA), ['can-join', ['start-later'], ['join']]);
});

test('once every place is taken: only the organizer may start, and nobody may join', () => {
  const full = circle({ stage: 'Joining', wallets: [ADA, BORA, CAN] });
  assert.deepEqual(partOf(full, ADA), ['can-start', [], ['start']]);
  assert.deepEqual(partOf(full, BORA), ['wait-start', [], []]);
  assert.deepEqual(partOf(full, OUTSIDER), ['full-no-place', [], []]);
  // An organizer who took no place still starts the circle.
  assert.deepEqual(partOf(circle({ stage: 'Joining', wallets: [BORA, CAN], organizer: ADA }), ADA), ['can-start', [], ['start']]);
  // One place free is not full: the edge on the other side.
  assert.deepEqual(partOf(circle({ stage: 'Joining', wallets: [ADA, BORA], count: 3 }), ADA)[2], []);
});

test('in a round with time left: a member pays once, and nobody else has a button', () => {
  const round = circle({ paid: [BORA] });
  assert.deepEqual(partOf(round, ADA), ['pay', [], ['pay']]);
  assert.deepEqual(partOf(round, BORA), ['paid', [], []]);
  assert.deepEqual(partOf(round, OUTSIDER), ['not-member', [], []]);
});

test('a member whose wallet holds less test XLM than the contribution is not offered Pay, and is told why', () => {
  // The contribution is 10 test XLM. The contract refuses a wallet that holds less: exactly on it, and one unit on each side.
  const round = circle({ paid: [BORA] });
  const part = (holds) => {
    const view = yourPart(shown(round), ADA, holds);
    return [view.line, view.notes, view.actions];
  };
  assert.deepEqual(part(BigInt(10) * XLM - BigInt(1)), ['pay', ['too-little'], []]);
  assert.deepEqual(part(BigInt(10) * XLM), ['pay', [], ['pay']]);
  assert.deepEqual(part(BigInt(10) * XLM + BigInt(1)), ['pay', [], ['pay']]);
  assert.deepEqual(part(BigInt(0)), ['pay', ['too-little'], []]);
  // A balance the page has not read is no reason to hold Pay back: the contract decides.
  assert.deepEqual(part(null), ['pay', [], ['pay']]);
  // Only a payment that is due is held back: a member who paid, and a wallet with no place, read as before.
  assert.deepEqual(yourPart(shown(round), BORA, BigInt(0)).notes, []);
  assert.deepEqual(yourPart(shown(round), OUTSIDER, BigInt(0)).notes, []);
  // After the round's time, the member can still end the circle, and reads all three notes in order.
  const ends = START + DAY;
  const late = yourPart(shown(circle({ paid: [BORA], now: ends, ends })), ADA, BigInt(0));
  assert.deepEqual([late.notes, late.actions], [['too-little', 'late', 'can-end'], ['closeRound']]);
  // Joining moves no test XLM, so an empty wallet may still take a place.
  assert.deepEqual(yourPart(shown(circle({ stage: 'Joining', wallets: [ADA], count: 2 })), OUTSIDER, BigInt(0)).actions, ['join']);
});

test('once the round’s time is up with a payment missing: anyone may end the circle, and a late member may still pay', () => {
  const ends = START + DAY;
  const late = circle({ paid: [BORA], now: ends, ends });
  assert.deepEqual(partOf(late, ADA), ['pay', ['late', 'can-end'], ['pay', 'closeRound']]);
  assert.deepEqual(partOf(late, BORA), ['paid', ['can-end'], ['closeRound']]);
  assert.deepEqual(partOf(late, OUTSIDER), ['not-member', ['can-end'], ['closeRound']]);
  // One second earlier nobody may end it.
  const inTime = circle({ paid: [BORA], now: ends - 1, ends });
  assert.deepEqual(partOf(inTime, BORA), ['paid', [], []]);
  assert.deepEqual(partOf(inTime, OUTSIDER), ['not-member', [], []]);
});

test('once everyone has paid: anyone may send the pot, the round is never ended, and the member whose turn it is takes it', () => {
  const ends = START + DAY;
  for (const now of [ends - 1, ends, ends + 1]) {
    const ready = circle({ round: 2, paid: [ADA, BORA, CAN], now, ends });
    for (const wallet of [ADA, BORA, CAN, OUTSIDER]) {
      const view = yourPart(shown(ready), wallet);
      assert.equal(view.line, 'pot-ready');
      assert.deepEqual(view.actions, ['payOut'], 'a fully paid round is never closed, whatever the time');
      assert.equal(view.takesPot, wallet === BORA, wallet);
    }
  }
});

test('a complete circle offers nothing, and an ended one only a payment that can be taken back', () => {
  const complete = circle({ stage: 'Complete', round: 3 });
  for (const wallet of [ADA, BORA, OUTSIDER]) assert.deepEqual(partOf(complete, wallet), ['complete', [], []]);
  const ended = circle({ stage: 'Ended', round: 2, paid: [ADA, BORA], back: [ADA] });
  assert.deepEqual(partOf(ended, BORA), ['take-back', [], ['takeBack']]);
  assert.deepEqual(partOf(ended, ADA), ['took-back', [], []]);
  assert.deepEqual(partOf(ended, CAN), ['nothing-back', [], []]);
  assert.deepEqual(partOf(ended, OUTSIDER), ['nothing-back', [], []]);
});

/* ------------------------------------------------------------------------ */
/* The words                                                                */
/* ------------------------------------------------------------------------ */

test('amounts read as test XLM in the reader’s own number style, and a long address is shortened', () => {
  assert.equal(testMoneyWords(BigInt(30) * XLM, 'en'), '30 test XLM');
  assert.equal(testMoneyWords(BigInt(1_000) * XLM, 'en'), '1,000 test XLM');
  assert.equal(testMoneyWords(BigInt(1_000) * XLM, 'tr'), '1.000 test XLM');
  assert.equal(testMoneyWords(BigInt(15_000_000), 'tr'), '1,5 test XLM');
  assert.equal(shortAddress(ADA), `${ADA.slice(0, 4)}…${ADA.slice(-4)}`);
  assert.equal(shortAddress('GABC'), 'GABC');
});

test('one day and several days read differently, in both languages', () => {
  for (const locale of LANGUAGES) {
    assert.equal(daysWords(1, locale), t('circle.dayOne', locale));
    assert.equal(daysWords(2, locale), t('circle.dayMany', locale, { count: '2' }));
    assert.equal(daysWords(7, locale), t('circle.dayMany', locale, { count: '7' }));
    assert.ok(daysWords(7, locale).includes('7'));
  }
});

/** Every sentence a function of `circle-words.ts` can give, for one language. */
function everySentence(locale) {
  const values = { place: '2', round: '3', amount: '10 test XLM', pot: '30 test XLM' };
  const lines = ['not-published', 'reading', 'unreadable', 'gone', 'other-money', 'can-join', 'joined', 'can-start', 'wait-start', 'full-no-place', 'pay', 'paid', 'not-member', 'pot-ready', 'complete', 'take-back', 'took-back', 'nothing-back'];
  const calls = ['join', 'start', 'pay', 'payOut', 'closeRound', 'takeBack'];
  return [
    ...lines.map((line) => yourLineWords(line, values, locale)),
    ...['start-later', 'too-little', 'late', 'can-end'].map((note) => yourNoteWords(note, values, locale)),
    ...['turn', 'got-pot', 'paid', 'not-paid', 'took-back', 'can-take-back', 'did-not-pay'].map((mark) => markWords(mark, locale)),
    ...[{ kind: 'over' }, { kind: 'under-an-hour' }, { kind: 'hours', count: 5 }, { kind: 'days', count: 3 }].map((left) => timeLeftWords(left, locale)),
    ...calls.map((call) => actionWords(call, { amount: values.amount, member: 'GABC…WXYZ', takesPot: false }, locale)),
    actionWords('payOut', { amount: values.amount, member: 'GABC…WXYZ', takesPot: true }, locale),
    ...calls.map((call) => doneWords(call, locale)),
  ];
}

test('every state, mark, button and ending has its own words, with its values filled in, in both languages', () => {
  for (const locale of LANGUAGES) {
    const sentences = everySentence(locale);
    assert.equal(new Set(sentences).size, sentences.length, `${locale}: two different things read the same`);
    for (const sentence of sentences) {
      assert.ok(sentence.trim().length > 0);
      assert.ok(!/^circle\.|[{}]/.test(sentence), `${locale}: a bare key or an unfilled value: ${sentence}`);
    }
  }
  assert.ok(yourLineWords('pay', { place: '2', round: '3', amount: '10 test XLM', pot: '' }, 'en').includes('10 test XLM'));
  assert.ok(yourLineWords('can-join', { place: '2', round: '', amount: '', pot: '' }, 'tr').includes('2'));
  assert.ok(yourNoteWords('too-little', { amount: '10 test XLM' }, 'tr').includes('10 test XLM'));
  assert.ok(actionWords('payOut', { amount: '', member: 'GABC…WXYZ', takesPot: false }, 'tr').includes('GABC…WXYZ'));
});

const REFUSALS = [903, 904, 905, 906, 907, 908, 909, 910, 911, 912, 913, 914, 915];

test('each number the contract refuses with has its own words, in both languages', () => {
  for (const locale of LANGUAGES) {
    const general = problemWords('call-refused', locale);
    const words = REFUSALS.map((code) => refusalWords({ reason: 'call-refused', code }, 'pay', locale));
    assert.equal(new Set(words).size, REFUSALS.length, `${locale}: two refusals share one sentence`);
    for (const sentence of words) assert.notEqual(sentence, general);
    // The numbers beside the contract's own, and the ones that belong to publishing, read in the kit's words.
    for (const code of [0, 899, 900, 901, 902, 916, 2100]) {
      assert.equal(refusalWords({ reason: 'call-refused', code }, 'pay', locale), general, `${locale} ${code}`);
    }
    assert.equal(refusalWords({ reason: 'call-refused' }, 'pay', locale), general, 'a refusal with no number');
  }
  assert.equal(refusalWords({ reason: 'call-refused', code: 909 }, 'pay', 'en'), t('circle.refused.alreadyPaid', 'en'));
  assert.equal(refusalWords({ reason: 'call-refused', code: 912 }, 'closeRound', 'tr'), t('circle.refused.roundStillOpen', 'tr'));
  assert.equal(refusalWords({ reason: 'call-refused', code: 915 }, 'takeBack', 'en'), t('circle.refused.nothingToTakeBack', 'en'));
});

test('a payment the test money itself refused reads in words too: a low balance, a missing wallet, anything else', () => {
  for (const locale of LANGUAGES) {
    const general = problemWords('call-refused', locale);
    const low = refusalWords({ reason: 'call-refused', code: 10 }, 'pay', locale);
    const gone = refusalWords({ reason: 'call-refused', code: 6 }, 'payOut', locale);
    const other = refusalWords({ reason: 'call-refused', code: 4 }, 'pay', locale);
    assert.equal(low, t('circle.refused.belowWhatWalletKeeps', locale));
    assert.equal(gone, t('circle.refused.walletGone', locale));
    assert.equal(other, t('circle.refused.testMoneyNotMoved', locale));
    // Its numbers run from 1 to 15: both edges, and one beyond each.
    assert.equal(refusalWords({ reason: 'call-refused', code: 1 }, 'pay', locale), other);
    assert.equal(refusalWords({ reason: 'call-refused', code: 15 }, 'pay', locale), other);
    assert.equal(refusalWords({ reason: 'call-refused', code: 0 }, 'pay', locale), general);
    assert.equal(refusalWords({ reason: 'call-refused', code: 16 }, 'pay', locale), general);
  }
});

test('only starting says "only the organizer"; every other reason keeps the kit’s words', () => {
  for (const locale of LANGUAGES) {
    assert.equal(refusalWords({ reason: 'needs-another-signature' }, 'start', locale), t('circle.refused.onlyOrganizer', locale));
    assert.equal(refusalWords({ reason: 'needs-another-signature' }, 'pay', locale), problemWords('needs-another-signature', locale));
    for (const reason of ['declined', 'wrong-account', 'wrong-network', 'still-pending', 'unreachable', 'busy', 'contract-not-found', 'contract-archived']) {
      assert.equal(refusalWords({ reason }, 'pay', locale), problemWords(reason, locale), reason);
    }
    // A number never changes the words of a reason that is not the contract's refusal.
    assert.equal(refusalWords({ reason: 'declined', code: 909 }, 'pay', locale), problemWords('declined', locale));
  }
});

/* ------------------------------------------------------------------------ */
/* The app's own words, as a set                                            */
/* ------------------------------------------------------------------------ */

/** The app's own keys: the circle's, and the two the wallet card gained. */
const OWN = Object.keys(MESSAGES.en).filter((key) => key.startsWith('circle.') || key.startsWith('wallet.useAnother'));

/** Every message key written in the app's own code. */
function keysInCode() {
  const found = new Set();
  const folder = new URL('../app/', import.meta.url);
  for (const file of readdirSync(folder)) {
    if (!/\.(?:ts|tsx|jsx)$/.test(file)) continue;
    for (const match of readFileSync(new URL(file, folder), 'utf8').matchAll(/\bt\(\s*'([A-Za-z0-9_.]+)'/g)) found.add(match[1]);
  }
  return found;
}

test('every word of the app’s own is used by a page, and every key a page uses has words in both languages', () => {
  assert.ok(OWN.length > 100, 'the app’s own words were not found, so nothing here was measured');
  const used = keysInCode();
  assert.deepEqual(OWN.filter((key) => !used.has(key)), [], 'words that no file uses');
  for (const key of used) {
    for (const locale of LANGUAGES) assert.equal(typeof MESSAGES[locale][key], 'string', `${locale} has no words for ${key}`);
  }
});

/** How Tellop's Stellar page writes a value's name: its words apart, the first letter a capital, in every language. */
const asTellopNamesIt = (name) => {
  const words = name.replace(/_+/g, ' ').trim().toLowerCase();
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

/** The guide's name for each value of the contract, by the value's own name in the values file. */
const VALUE_NAMES = {
  organizer: 'circle.value.organizer',
  money_contract: 'circle.value.moneyContract',
  contribution: 'circle.value.contribution',
  member_count: 'circle.value.memberCount',
  round_days: 'circle.value.roundDays',
};

test('the guide names each value as Tellop’s Stellar page names it, the same in both languages', () => {
  const values = JSON.parse(readFileSync(new URL('../stellar/contracts/circle.values.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(VALUE_NAMES), Object.keys(values), 'a value of the contract has no name in the guide');
  for (const [name, key] of Object.entries(VALUE_NAMES)) {
    for (const locale of LANGUAGES) assert.equal(t(key, locale), asTellopNamesIt(name), `${locale} ${name}`);
  }
  assert.equal(asTellopNamesIt('money_contract'), 'Money contract');
  // No sentence of the app's own shows a value's name as the code writes it.
  for (const locale of LANGUAGES) {
    for (const key of OWN) assert.ok(!/[a-z]_[a-z]/.test(MESSAGES[locale][key]), `${locale} ${key}`);
  }
});

/** The keys that count days of time, where the Turkish word for a day belongs. */
const DAYS_OF_TIME = ['circle.how.publish', 'circle.deadline', 'circle.left.days', 'circle.dayOne', 'circle.dayMany', 'circle.guide.roundDays'];

test('in Turkish the circle is always "altın günü" in full, so that "gün" alone only ever means a day of time', () => {
  // The same word names the circle in everyday talk ("güne katıl") and counts the days of a round on this page.
  const bareDay = (words) => /(?<!\p{L})gün/iu.test(words.replace(/altın gün[\p{L}’']*/giu, ''));
  const found = [...OWN, 'app.title', 'app.tagline'].filter((key) => bareDay(MESSAGES.tr[key]));
  assert.deepEqual(found.filter((key) => !DAYS_OF_TIME.includes(key)), [], 'a sentence names the circle with the word for a day');
  assert.deepEqual(DAYS_OF_TIME.filter((key) => !found.includes(key)), [], 'a key in the list counts no days');
  // Without these, a test that could never match would pass as well as one that works.
  assert.ok(bareDay('Bu gün bulunamadı.') && bareDay('Günü başlat') && bareDay('Altın gününü 3 gün içinde başlat'));
  assert.ok(!bareDay('Altın gününü başlat') && !bareDay('Bugün') && !bareDay('Altın günü, düzenleyen kişiyi bekliyor.'));
});

test('the app’s own words are written in Turkish, never left in English', () => {
  // The five value names are the one exception: Tellop's Stellar page writes them the same way in every language.
  const sameOnPurpose = Object.values(VALUE_NAMES);
  for (const key of OWN) if (!sameOnPurpose.includes(key)) assert.notEqual(MESSAGES.tr[key], MESSAGES.en[key], key);
  for (const key of ['app.title', 'app.tagline']) assert.notEqual(MESSAGES.tr[key], MESSAGES.en[key], key);
  // A language with no words of its own for the app's name shows the English name, never the kit's.
  for (const locale of Object.keys(MESSAGES)) assert.equal(typeof t('app.title', locale), 'string');
  assert.equal(t('app.title', 'de'), MESSAGES.en['app.title']);
});

/** Words the app's own sentences never use: machinery, a claim that anyone checked the contract, and the main network. */
const NEVER = [
  /\btransactions?\b/i,
  /\bhash\b/i,
  /\bxdr\b/i,
  /\btokens?\b/i,
  /\bsoroban\b/i,
  /\bstroops?\b/i,
  /\bsmart contract\b/i,
  /\baudit/i,
  /\breviewed\b/i,
  /\bverified\b/i,
  /\bsafe\b/i,
  /\bsecure\b/i,
  /\bmain ?net/i,
  /\bmain network\b/i,
  /\bana ağ/i,
  /\bdenetlen/i,
  /\bgüvenli\b/i,
  /\bonaylı\b/i,
  /\bişlem\b/i,
  /\bsatır/i,
];

test('the app’s own words name no machinery, never call the contract checked, and never offer the main network', () => {
  const found = [];
  for (const locale of LANGUAGES) {
    for (const key of [...OWN, 'app.title', 'app.tagline']) {
      for (const never of NEVER) if (never.test(MESSAGES[locale][key])) found.push(`${locale} ${key}: ${never}`);
    }
  }
  assert.deepEqual(found, []);
  // Without this, a list that could never match would pass as well as one that works.
  assert.ok(NEVER.some((never) => never.test('Your transaction is safe.')));
});

test('every amount in the app’s own words is test XLM, never another money’s name or sign', () => {
  // The codes in capitals only: "try" is an ordinary English word.
  const otherMoney = (words) => /[$€₺£]/.test(words) || /\b(?:USD|TRY|EUR)\b/.test(words) || /\b(?:lira|dollars?|euros?)\b/i.test(words);
  for (const locale of LANGUAGES) {
    for (const key of OWN) assert.ok(!otherMoney(MESSAGES[locale][key]), `${locale} ${key}`);
  }
  assert.ok(otherMoney('Pay 10 TRY') && otherMoney('5 dollars') && otherMoney('₺5') && !otherMoney('Try 10 test XLM'));
});
