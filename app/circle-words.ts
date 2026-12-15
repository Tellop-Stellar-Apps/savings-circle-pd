/**
 * The savings circle's own words: amounts, time left, each member's marks, the
 * connected wallet's part, how each step ended and why the contract said no.
 *
 * Every sentence is in `lib/i18n/locales/` in English and Turkish. The message
 * keys are written out one by one, never built from a value, so that Tellop's
 * word checks, which look for keys written in the code, can see each of them.
 */

import { formatDate, formatDecimal, formatTime } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import type { CircleCall, CircleProblem } from '../lib/stellar/circle.ts';
import { formatTestMoney } from '../lib/stellar/network.ts';

import type { MemberMark, TimeLeft, YourLine, YourNote } from './circle-view.ts';
import { problemWords } from './stellar-problems.ts';

/** An amount of test money in words: "30 test XLM". `stroops` is the amount in the test money's smallest units. */
export function testMoneyWords(stroops: bigint, locale: Locale): string {
  return t('stellar.testMoney', locale, { amount: formatDecimal(formatTestMoney(stroops), locale) });
}

/** A wallet address shortened for reading: its first and last four characters. */
export function shortAddress(address: string): string {
  return address.length <= 12 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** A length in days: "1 day", "7 days". */
export function daysWords(count: number, locale: Locale): string {
  return count === 1 ? t('circle.dayOne', locale) : t('circle.dayMany', locale, { count: String(count) });
}

/** A moment the network gave in seconds, as a day and a time on this computer. */
export function momentWords(seconds: number, locale: Locale): { readonly date: string; readonly time: string } {
  const moment = new Date(seconds * 1000);
  return { date: formatDate(moment, locale), time: formatTime(moment, locale) };
}

/** How long the running round still has. */
export function timeLeftWords(left: TimeLeft, locale: Locale): string {
  switch (left.kind) {
    case 'over':
      return t('circle.left.over', locale);
    case 'under-an-hour':
      return t('circle.left.underAnHour', locale);
    case 'hours':
      return t('circle.left.hours', locale, { count: String(left.count) });
    case 'days':
      return t('circle.left.days', locale, { count: String(left.count) });
  }
}

/** What the list says about a member. */
export function markWords(mark: MemberMark, locale: Locale): string {
  switch (mark) {
    case 'turn':
      return t('circle.mark.turn', locale);
    case 'got-pot':
      return t('circle.mark.gotPot', locale);
    case 'paid':
      return t('circle.mark.paid', locale);
    case 'not-paid':
      return t('circle.mark.notPaid', locale);
    case 'took-back':
      return t('circle.mark.tookBack', locale);
    case 'can-take-back':
      return t('circle.mark.canTakeBack', locale);
    case 'did-not-pay':
      return t('circle.mark.didNotPay', locale);
  }
}

/** The values a sentence about the connected wallet's part may name. */
export type YourValues = {
  /** This wallet's place, or the place it would take. */
  readonly place: string;
  readonly round: string;
  /** One contribution. */
  readonly amount: string;
  /** The whole pot of a round. */
  readonly pot: string;
};

/** The one sentence the connected wallet reads about its own part. */
export function yourLineWords(line: YourLine, values: YourValues, locale: Locale): string {
  switch (line) {
    case 'not-published':
      return t('circle.you.notPublished', locale);
    case 'reading':
      return t('circle.reading', locale);
    case 'unreadable':
      return t('circle.you.unreadable', locale);
    case 'gone':
      return t('circle.you.gone', locale);
    case 'other-money':
      return t('circle.you.otherMoney', locale);
    case 'can-join':
      return t('circle.you.canJoin', locale, { place: values.place });
    case 'joined':
      return t('circle.you.joined', locale, { place: values.place });
    case 'can-start':
      return t('circle.you.canStart', locale);
    case 'wait-start':
      return t('circle.you.waitStart', locale);
    case 'full-no-place':
      return t('circle.you.fullNoPlace', locale);
    case 'pay':
      return t('circle.you.pay', locale, { round: values.round, amount: values.amount });
    case 'paid':
      return t('circle.you.paid', locale, { round: values.round });
    case 'not-member':
      return t('circle.you.notMember', locale);
    case 'pot-ready':
      return t('circle.you.potReady', locale, { amount: values.pot });
    case 'complete':
      return t('circle.you.complete', locale);
    case 'take-back':
      return t('circle.you.takeBack', locale, { amount: values.amount });
    case 'took-back':
      return t('circle.you.tookBack', locale);
    case 'nothing-back':
      return t('circle.you.nothingBack', locale);
  }
}

/** A sentence more about the connected wallet's part. */
export function yourNoteWords(note: YourNote, values: Pick<YourValues, 'amount'>, locale: Locale): string {
  switch (note) {
    case 'start-later':
      return t('circle.you.startLater', locale);
    case 'too-little':
      return t('circle.you.tooLittle', locale, { amount: values.amount });
    case 'late':
      return t('circle.you.late', locale);
    case 'can-end':
      return t('circle.you.canEnd', locale);
  }
}

/** The words on a step's button. `member` is the short address of the member whose turn it is. */
export function actionWords(call: CircleCall, values: { readonly amount: string; readonly member: string; readonly takesPot: boolean }, locale: Locale): string {
  switch (call) {
    case 'join':
      return t('circle.action.join', locale);
    case 'start':
      return t('circle.action.start', locale);
    case 'pay':
      return t('circle.action.pay', locale, { amount: values.amount });
    case 'payOut':
      return values.takesPot ? t('circle.action.takePot', locale) : t('circle.action.payOut', locale, { member: values.member });
    case 'closeRound':
      return t('circle.action.closeRound', locale);
    case 'takeBack':
      return t('circle.action.takeBack', locale);
  }
}

/** What the page says once a step went through. */
export function doneWords(call: CircleCall, locale: Locale): string {
  switch (call) {
    case 'join':
      return t('circle.done.join', locale);
    case 'start':
      return t('circle.done.start', locale);
    case 'pay':
      return t('circle.done.pay', locale);
    case 'payOut':
      return t('circle.done.payOut', locale);
    case 'closeRound':
      return t('circle.done.closeRound', locale);
    case 'takeBack':
      return t('circle.done.takeBack', locale);
  }
}

/**
 * The words for each number the circle's contract refuses with (`Error` in
 * `contracts/circle/src/lib.rs`, 903 to 915), or `null` for a number that is
 * not the circle's own. 900 to 902 belong to publishing and never reach a page.
 */
function circleRefusalWords(code: number, locale: Locale): string | null {
  switch (code) {
    case 903:
      return t('circle.refused.alreadyStarted', locale);
    case 904:
      return t('circle.refused.circleFull', locale);
    case 905:
      return t('circle.refused.alreadyMember', locale);
    case 906:
      return t('circle.refused.placesStillFree', locale);
    case 907:
      return t('circle.refused.notRunning', locale);
    case 908:
      return t('circle.refused.notAMember', locale);
    case 909:
      return t('circle.refused.alreadyPaid', locale);
    case 910:
      return t('circle.refused.notEnoughTestMoney', locale);
    case 911:
      return t('circle.refused.paymentsMissing', locale);
    case 912:
      return t('circle.refused.roundStillOpen', locale);
    case 913:
      return t('circle.refused.everyonePaid', locale);
    case 914:
      return t('circle.refused.notEnded', locale);
    case 915:
      return t('circle.refused.nothingToTakeBack', locale);
    default:
      return null;
  }
}

/**
 * The words for the numbers the test money's own contract refuses with, which
 * reach the page when a payment inside a step fails: 10 is a balance that is
 * too low (the small amount every wallet keeps counts), 6 a wallet that is no
 * longer on the test network. Its other numbers (1 to 15) share one sentence.
 */
function testMoneyRefusalWords(code: number, locale: Locale): string | null {
  if (code === 10) return t('circle.refused.belowWhatWalletKeeps', locale);
  if (code === 6) return t('circle.refused.walletGone', locale);
  return code >= 1 && code <= 15 ? t('circle.refused.testMoneyNotMoved', locale) : null;
}

/**
 * Why a step did not go ahead, in words. A refusal by the contract reads in
 * its own words by its number; `start` from a wallet that is not the
 * organizer's says so; every other reason reads in the kit's words.
 */
export function refusalWords(problem: Pick<CircleProblem, 'reason' | 'code'>, call: CircleCall | null, locale: Locale): string {
  if (problem.reason === 'call-refused' && problem.code !== undefined) {
    const own = circleRefusalWords(problem.code, locale) ?? testMoneyRefusalWords(problem.code, locale);
    if (own !== null) return own;
  }
  if (problem.reason === 'needs-another-signature' && call === 'start') return t('circle.refused.onlyOrganizer', locale);
  return problemWords(problem.reason, locale);
}
