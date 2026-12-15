'use client';

import { Check, CloudOff, Coins, Eraser, Hourglass, PartyPopper, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import type { Circle, CircleCall } from '../lib/stellar/circle.ts';
import { balanceToStroops } from '../lib/stellar/network.ts';

import { CopyLine } from './circle-copy.tsx';
import { EXAMPLE_CIRCLE } from './circle-example.ts';
import { PublishGuide } from './circle-guide.tsx';
import { CircleRing, RingKey, SeatMark } from './circle-ring.tsx';
import { everyonePaid, freePlaces, memberRows, paidCount, potOf, ringKeyOf, seatsOf, timeIsUp, timeLeft, turnOf, yourPart } from './circle-view.ts';
import type { CircleState, MemberMark, MemberRow, Seat, SeatLook } from './circle-view.ts';
import {
  actionWords,
  daysWords,
  markWords,
  momentWords,
  shortAddress,
  testMoneyWords,
  timeLeftWords,
  yourLineWords,
  yourNoteWords,
} from './circle-words.ts';
import { problemWords } from './stellar-problems.ts';
import { Note, OutcomeLine, WaitButton, WalletCard } from './wallet-card.tsx';
import type { Outcome, WalletHold } from './wallet-card.tsx';
import type { ChangeWait } from './wallet-wait.ts';

/**
 * The savings circle's working part, drawn from what it is handed: the cloth
 * with the ring of seats on it (the example before the circle is published),
 * the wallet card with the connected wallet's own part, and the card with the
 * rules and the members in order. Before publishing, what to fill in follows
 * under them (`circle-guide.tsx`).
 *
 * Nothing here finds anything out: `circle-area.tsx` does, and hands it down.
 * So every state can be drawn, and checked, without a wallet or a network.
 * What shows is decided in `circle-view.ts`, and the words come from
 * `circle-words.ts`. How it looks is `globals.css` ("The savings circle").
 */

/** How each mark of a member is drawn: the kit's badge looks, by name. */
const MARK_LOOK: Readonly<Record<MemberMark, 'default' | 'secondary' | 'outline'>> = Object.freeze({
  turn: 'default',
  'got-pot': 'outline',
  paid: 'secondary',
  'not-paid': 'outline',
  'took-back': 'secondary',
  'can-take-back': 'default',
  'did-not-pay': 'outline',
});

/** One place in the order: its seat as the ring draws it, the wallet, and what the list says about it. */
function MemberLine({ row, seat, locale }: { readonly row: MemberRow; readonly seat: Seat; readonly locale: Locale }) {
  const turn = row.marks.includes('turn');
  return (
    <li className="circle-member" data-free={row.wallet === null ? '' : undefined} data-turn={turn ? '' : undefined} data-you={row.you ? '' : undefined}>
      <SeatMark seat={seat} />
      <div className="circle-member-body">
        {row.wallet === null ? (
          <p className="circle-member-name text-muted-foreground">{t('circle.member.freePlace', locale)}</p>
        ) : (
          <p className="circle-member-name" title={row.wallet}>
            {shortAddress(row.wallet)}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {row.you ? <Badge>{t('circle.member.you', locale)}</Badge> : null}
          {row.organizer ? <Badge variant="outline">{t('circle.member.organizer', locale)}</Badge> : null}
          {row.marks.map((mark) => (
            <Badge key={mark} variant={MARK_LOOK[mark]}>
              {mark === 'paid' ? <Check aria-hidden="true" /> : null}
              {mark === 'not-paid' ? <Hourglass aria-hidden="true" /> : null}
              {markWords(mark, locale)}
            </Badge>
          ))}
        </div>
      </div>
    </li>
  );
}

/** The sentences about where the circle is now. */
function stageLines(circle: Circle, wallet: string | null, example: boolean, locale: Locale): readonly string[] {
  switch (circle.stage) {
    case 'joining':
      return [
        freePlaces(circle) > 0
          ? t('circle.stage.joining', locale, { taken: String(circle.members.length), count: String(circle.memberCount) })
          : t('circle.stage.full', locale),
      ];
    case 'complete':
      return [t('circle.stage.complete', locale, { amount: testMoneyWords(potOf(circle), locale) }), t('circle.stage.again', locale)];
    case 'ended':
      return [t('circle.stage.ended', locale, { round: String(circle.round) }), t('circle.stage.again', locale)];
    case 'running': {
      const lines: string[] = [];
      const turn = turnOf(circle);
      if (turn !== null) {
        lines.push(turn.wallet === wallet ? t('circle.turnYou', locale) : t('circle.turn', locale, { member: shortAddress(turn.wallet) }));
      }
      lines.push(t('circle.paidCount', locale, { paid: String(paidCount(circle)), count: String(circle.memberCount) }));
      if (everyonePaid(circle)) {
        lines.push(t('circle.stage.allPaid', locale));
        return lines;
      }
      if (timeIsUp(circle)) {
        lines.push(t('circle.stage.timeUp', locale));
        return lines;
      }
      // The example has no day of its own: only how long is left.
      if (!example) lines.push(t('circle.deadline', locale, momentWords(circle.roundEnds, locale)));
      const left = timeLeft(circle);
      if (left !== null) lines.push(timeLeftWords(left, locale));
      return lines;
    }
  }
}

/** The word the key under the ring gives a look of a seat: the same word the list of members uses. */
function lookWords(look: SeatLook, locale: Locale): string {
  switch (look) {
    case 'paid':
      return markWords('paid', locale);
    case 'not-paid':
      return markWords('not-paid', locale);
    case 'turn':
      return markWords('turn', locale);
    case 'free':
      return t('circle.member.freePlace', locale);
  }
}

/**
 * The circle at its table: the ring of seats with the pot in the middle, the
 * key to the seats, and under it the sentences about where the circle is now.
 * `wallet` is the connected wallet (its own seat is marked), or `null`.
 * `example` draws the fixed example, which shows no day.
 */
export function CircleBoard(props: { readonly circle: Circle; readonly wallet: string | null; readonly example: boolean; readonly locale: Locale }) {
  const { circle, wallet, locale } = props;
  const pot = testMoneyWords(potOf(circle), locale);
  const seats = seatsOf(circle, wallet);

  return (
    <>
      <CircleRing seats={seats} you={t('circle.member.you', locale)}>
        {/* A complete circle sets its mark larger, over the words: the one festive moment of the page. */}
        <p className="circle-pot-label" data-complete={circle.stage === 'complete' ? '' : undefined}>
          {circle.stage === 'complete' ? <PartyPopper aria-hidden="true" /> : <Coins aria-hidden="true" />}
          {t('circle.fact.pot', locale)}
        </p>
        {/* A long amount is set a step smaller, so that it stays on one line inside the ring. */}
        <p className="circle-pot-amount" data-long={pot.length > 12 ? '' : undefined}>
          {pot}
        </p>
        {circle.stage === 'running' ? (
          <h3 className="circle-round">{t('circle.stage.round', locale, { round: String(circle.round), count: String(circle.memberCount) })}</h3>
        ) : null}
      </CircleRing>
      <RingKey items={ringKeyOf(circle, seats).map((look) => ({ look, words: lookWords(look, locale) }))} />
      <div className="circle-cloth-lines">
        {stageLines(circle, wallet, props.example, locale).map((line) => (
          <p className="m-0" key={line}>
            {line}
          </p>
        ))}
      </div>
    </>
  );
}

/**
 * The rules of the circle and its members in the order they take the pot.
 * `example` marks the card of the made-up circle, as its first line: its
 * wallets belong to nobody, and the card says so itself, wherever it stands
 * on the page.
 */
function CircleDetails(props: { readonly circle: Circle; readonly wallet: string | null; readonly example: boolean; readonly locale: Locale }) {
  const { circle, wallet, locale } = props;
  const rows = memberRows(circle, wallet);
  const seats = seatsOf(circle, wallet);
  const organizer = shortAddress(circle.organizer);

  return (
    <Card className="circle-card circle-details">
      <CardContent className="flex flex-col gap-6">
        {props.example ? <Badge className="circle-example-mark circle-details-mark">{t('circle.example.badge', locale)}</Badge> : null}
        <dl className="circle-facts">
          <div>
            <dt>{t('circle.fact.contribution', locale)}</dt>
            <dd>{testMoneyWords(circle.contribution, locale)}</dd>
          </div>
          <div>
            <dt>{t('circle.fact.roundLength', locale)}</dt>
            <dd>{daysWords(circle.roundDays, locale)}</dd>
          </div>
          <div>
            <dt>{t('circle.fact.organizer', locale)}</dt>
            <dd title={circle.organizer}>{circle.organizer === wallet ? t('circle.fact.you', locale, { member: organizer }) : organizer}</dd>
          </div>
        </dl>

        <div className="flex flex-col gap-3">
          <h3 className="circle-subtitle">{t('circle.members.title', locale)}</h3>
          <ol className="circle-members">
            {rows.map((row, at) => (
              <MemberLine key={row.place} locale={locale} row={row} seat={seats[at]} />
            ))}
          </ol>
        </div>
      </CardContent>
    </Card>
  );
}

/** The button that reads the circle again: the page never reads on a timer. */
function ReadAgain(props: { readonly locale: Locale; readonly busy: boolean; readonly onReadAgain: () => void }) {
  return (
    <Button className="circle-button-small text-foreground" disabled={props.busy} onClick={props.onReadAgain} variant="outline">
      <RefreshCw aria-hidden="true" data-icon="inline-start" />
      {t('circle.readAgain', props.locale)}
    </Button>
  );
}

/** What {@link CircleScreen} is handed. */
export type CircleScreenProps = {
  readonly locale: Locale;
  readonly state: CircleState;
  readonly hold: WalletHold;
  /** The kit's own address of test XLM, handed down from server code. */
  readonly testMoneyContract: string;
  /** The step underway, and its wait. */
  readonly running: CircleCall | null;
  readonly stepWait: ChangeWait | null;
  /** How the last step ended. */
  readonly outcome: Outcome | null;
  /** A reading is underway: "Read again" rests. */
  readonly readingNow: boolean;
  readonly onReadAgain: () => void;
  readonly onStep: (call: CircleCall) => void;
};

/** A circle that cannot be drawn: the empty table with `mark` in its middle, and the state's own words and button under it. */
function EmptyTable(props: { readonly mark: ReactNode; readonly children: ReactNode }) {
  return (
    <>
      <CircleRing seats={[]} you="">
        <span aria-hidden="true" className="circle-ring-mark">
          {props.mark}
        </span>
      </CircleRing>
      <div className="circle-cloth-lines">{props.children}</div>
    </>
  );
}

/** The cloth: the circle at its table, for each state the page can be in. */
function CircleStage(props: CircleScreenProps) {
  const { locale, state } = props;
  const wallet = props.hold.wallet.kind === 'connected' ? props.hold.wallet.address : null;
  const readAgain = <ReadAgain busy={props.readingNow || props.hold.busy} locale={locale} onReadAgain={props.onReadAgain} />;

  if (state.kind === 'not-published') {
    return (
      <section className="circle-cloth">
        <div className="circle-cloth-head">
          <h3 className="circle-cloth-title">
            {t('circle.example.title', locale)}
            <Badge className="circle-example-mark">{t('circle.example.badge', locale)}</Badge>
          </h3>
          <p className="circle-cloth-note">{t('circle.example.note', locale)}</p>
        </div>
        <CircleBoard circle={EXAMPLE_CIRCLE} example locale={locale} wallet={null} />
      </section>
    );
  }

  return (
    <section className="circle-cloth">
      <div className="circle-cloth-head">
        <h3 className="circle-cloth-title">{t('circle.card.title', locale)}</h3>
      </div>

      {state.kind === 'reading' ? (
        <EmptyTable mark={<Spinner aria-hidden="true" aria-label={undefined} className="motion-reduce:animate-none" role={undefined} />}>
          <p className="m-0" role="status">
            {t('circle.reading', locale)}
          </p>
        </EmptyTable>
      ) : null}

      {state.kind === 'gone' ? (
        <EmptyTable mark={<Eraser />}>
          <p className="m-0">{t('circle.gone', locale)}</p>
          {readAgain}
        </EmptyTable>
      ) : null}

      {state.kind === 'other-money' ? (
        <EmptyTable mark={<Coins />}>
          <p className="m-0">{t('circle.otherMoney', locale)}</p>
          <CopyLine locale={locale} value={props.testMoneyContract} />
        </EmptyTable>
      ) : null}

      {state.kind === 'problem' ? (
        <EmptyTable mark={<CloudOff />}>
          <p className="m-0">{problemWords(state.problem.reason, locale)}</p>
          {readAgain}
        </EmptyTable>
      ) : null}

      {state.kind === 'shown' ? (
        <>
          <CircleBoard circle={state.circle} example={false} locale={locale} wallet={wallet} />
          <div className="circle-cloth-foot">
            <p className="m-0">{t('circle.asOf', locale, momentWords(state.circle.timeNow, locale))}</p>
            {readAgain}
          </div>
        </>
      ) : null}
    </section>
  );
}

/** The connected wallet's own part, inside the wallet card: what it reads, and only the buttons it may use. */
function YourPart(props: CircleScreenProps & { readonly address: string }) {
  const { locale, state } = props;
  // The wallet's test XLM, as far as the page has read it: a member who holds less than the contribution is not offered Pay.
  const holds = props.hold.balance.kind === 'funded' ? balanceToStroops(props.hold.balance.testMoney) : null;
  const view = yourPart(state, props.address, holds);
  const circle = state.kind === 'shown' ? state.circle : null;
  const amount = circle === null ? '' : testMoneyWords(circle.contribution, locale);
  const turn = circle === null ? null : turnOf(circle);
  const values = {
    place: view.place === null ? '' : String(view.place),
    round: circle === null ? '' : String(circle.round),
    amount,
    pot: circle === null ? '' : testMoneyWords(potOf(circle), locale),
  };

  return (
    <section className="circle-yours">
      <h3 className="circle-subtitle">{t('circle.you.title', locale)}</h3>
      <p className="circle-yours-line">{yourLineWords(view.line, values, locale)}</p>
      {view.notes.map((note) =>
        // Why there is no Pay button stands in a note of its own, where the button would be; the other notes are quiet lines.
        note === 'too-little' ? (
          <Note key={note} mark={<Coins aria-hidden="true" />} tone="plain">
            <p className="m-0">{yourNoteWords(note, { amount }, locale)}</p>
          </Note>
        ) : (
          <p className="m-0 text-sm text-muted-foreground" key={note}>
            {yourNoteWords(note, { amount }, locale)}
          </p>
        ),
      )}
      {view.actions.length === 0 ? null : (
        <div className="flex flex-wrap items-start gap-3">
          {view.actions.map((call) => (
            <WaitButton
              busy={props.hold.busy}
              key={call}
              locale={locale}
              onClick={() => props.onStep(call)}
              variant={call === 'closeRound' ? 'destructive' : undefined}
              wait={props.running === call ? props.stepWait : null}
            >
              {actionWords(call, { amount, member: turn === null ? '' : shortAddress(turn.wallet), takesPot: view.takesPot }, locale)}
            </WaitButton>
          ))}
        </div>
      )}
      <OutcomeLine locale={locale} outcome={props.outcome} />
    </section>
  );
}

/**
 * The whole working part. On a wide screen it is two columns: what the page
 * opens with (`opening`, from `page.tsx`) and the wallet card on the left, the
 * cloth and the members on the right. On a phone it is one column in the order
 * written here: the opening, the cloth, the wallet, the members.
 */
export function CircleScreen(props: CircleScreenProps & { readonly opening?: ReactNode }) {
  const { locale, state } = props;
  const wallet = props.hold.wallet.kind === 'connected' ? props.hold.wallet.address : null;
  // The circle whose rules and members are listed: the person's own, or the example before it is published.
  const listed = state.kind === 'shown' ? state.circle : state.kind === 'not-published' ? EXAMPLE_CIRCLE : null;

  return (
    <>
      <div className="circle-layout">
        {props.opening}
        {/* The working part has a heading of its own for a person who moves through the page by headings; it is not drawn. */}
        <h2 className="sr-only" id="circle-work-title">
          {t('circle.work.title', locale)}
        </h2>
        <CircleStage {...props} />
        <WalletCard className="circle-card circle-wallet" hold={props.hold} intro={t('circle.wallet.intro', locale)} locale={locale}>
          {(address) => <YourPart {...props} address={address} />}
        </WalletCard>
        {listed === null ? null : (
          <CircleDetails circle={listed} example={state.kind === 'not-published'} locale={locale} wallet={state.kind === 'shown' ? wallet : null} />
        )}
      </div>
      {state.kind === 'not-published' ? <PublishGuide locale={locale} testMoneyContract={props.testMoneyContract} wallet={wallet} /> : null}
    </>
  );
}
