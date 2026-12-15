'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import type { Locale } from '../lib/i18n/index.js';
import type { CircleCall } from '../lib/stellar/circle.ts';

import { NOTHING_READ, followCircle } from './circle-live.ts';
import { CircleScreen } from './circle-screen.tsx';
import { circleState } from './circle-view.ts';
import { doneWords, refusalWords } from './circle-words.ts';
import { useWait, useWallet } from './wallet-card.tsx';
import type { Outcome } from './wallet-card.tsx';

/**
 * The savings circle's working part: holds what the page has found out, and
 * hands it to `circle-screen.tsx` to draw. `contractId` is the published
 * circle's address, or `null` before the person publishes it;
 * `testMoneyContract` is the kit's own address of test XLM. Both come from
 * server code (`page.tsx`). `children` is what the page opens with (its name
 * and what it is): it is only handed on, to be drawn beside the circle.
 *
 * What is asked of the network, and when, is `circle-live.ts` (the circle) and
 * `wallet-live.ts` (the wallet): one reading of a published circle as the page
 * loads, one more after a step, and never one on a timer. This file makes no
 * such call itself and sets no timer, so those rules are tested where they are
 * kept (`tests/circle-live.test.mjs`).
 *
 * Every step is for the connected wallet only, and while one is underway every
 * other button rests.
 */
export function CircleArea(props: {
  readonly locale: Locale;
  readonly contractId: string | null;
  readonly testMoneyContract: string;
  readonly children?: ReactNode;
}) {
  const { locale, contractId } = props;
  const hold = useWallet(locale);
  const [now, setNow] = useState(NOTHING_READ);
  const [running, setRunning] = useState<CircleCall | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const stepWait = useWait();
  const circle = useMemo(() => followCircle(contractId, setNow), [contractId]);

  // As the page loads: the one reading of a published circle.
  useEffect(() => {
    circle.load();
  }, [circle]);

  // How a step ended belongs to the wallet that made it: another wallet starts with no line.
  const address = hold.wallet.kind === 'connected' ? hold.wallet.address : null;
  useEffect(() => {
    setOutcome(null);
  }, [address]);

  const step = (call: CircleCall) => {
    if (contractId === null || address === null || hold.busy) return;
    void (async () => {
      setOutcome(null);
      setRunning(call);
      const answer = await stepWait.run((onStage) => circle.step(address, call, onStage), hold.setBusy);
      setRunning(null);
      if (answer.ok) {
        setOutcome({ ok: true, words: doneWords(call, locale), hash: answer.hash });
        hold.readBalance(address, true);
        return;
      }
      setOutcome({ ok: false, words: refusalWords(answer, call, locale), hash: answer.hash });
    })();
  };

  return (
    <CircleScreen
      hold={hold}
      locale={locale}
      onReadAgain={circle.readAgain}
      onStep={step}
      opening={props.children}
      outcome={outcome}
      readingNow={now.readingNow}
      running={running}
      state={circleState(contractId !== null, now.reading, props.testMoneyContract)}
      stepWait={stepWait.wait}
      testMoneyContract={props.testMoneyContract}
    />
  );
}
