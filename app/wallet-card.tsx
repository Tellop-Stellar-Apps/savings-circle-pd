'use client';

import { ArrowUpRight, CircleAlert, CircleCheck, MonitorUp, Wallet as WalletIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

import { formatDecimal } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { insideTellopPreview } from '../lib/stellar/freighter.ts';
import { balanceToStroops, explorerTxUrl, formatTestMoney } from '../lib/stellar/network.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';

import { shortAddress } from './circle-words.ts';
import { problemWords } from './stellar-problems.ts';
import { askForTestMoney, balanceOf, connectFrom, connectedNow, lookForWallet, whileConnecting } from './wallet-live.ts';
import type { Balance, Wallet } from './wallet-live.ts';
import { waitView, watchChanges } from './wallet-wait.ts';
import type { ChangeWait } from './wallet-wait.ts';

export type { Balance, Wallet } from './wallet-live.ts';

/**
 * The page's one wallet flow: the kit's wallet card, with the kit's send form
 * taken out and a place for the app's own part put in.
 *
 * {@link useWallet} holds what the page has found out: whether it is inside
 * Tellop's preview, whether Varial (once called Freighter) is in this browser,
 * the connected wallet and its network, and its test XLM. What it asks of
 * Varial and of the network, and when, is `wallet-live.ts`: this file makes no
 * such call itself, and sets no timer.
 * {@link WalletCard} only draws what it is handed, so every state can be drawn
 * and checked without a wallet. The app's own part (`children`) is drawn only
 * for a connected wallet, on the test network, that holds test XLM: every
 * other state shows its own words, and never a button that would refuse.
 *
 * The rules it keeps (`AGENTS.md`, section 11):
 *  - Inside Tellop's preview no wallet can run, so the card shows the one-line
 *    hint to open the app in a browser, and draws no button to connect.
 *  - A browser without Varial gets words and a resting connect button.
 *  - No wallet, another network and no test XLM are ordinary states in words.
 *  - A wallet stays connected when a try to change to another one is declined.
 */

const VARIAL_SITE = 'https://varialwallet.com/';

/** How a step ended, in words. `hash` is set when the step is, or may be, on the network. */
export type Outcome = { readonly ok: boolean; readonly words: string; readonly hash: string | null };

/** Everything the card draws, and what its buttons do. */
export type WalletHold = {
  readonly wallet: Wallet;
  readonly balance: Balance;
  /** A step is underway somewhere on the page: every other button rests. */
  readonly busy: boolean;
  readonly setBusy: (busy: boolean) => void;
  readonly connectWait: ChangeWait | null;
  readonly fundingWait: ChangeWait | null;
  readonly fundingProblem: StellarProblem | null;
  readonly fundingOutcome: Outcome | null;
  /** Connects the wallet, or connects again with the account that is chosen in Varial now. */
  readonly connect: () => void;
  readonly getTestMoney: (address: string) => void;
  /** Reads the wallet's test XLM; `keep` leaves the last answer on screen meanwhile. */
  readonly readBalance: (address: string, keep: boolean) => void;
};

/** A balance as Stellar writes it ("10000.0000000"), in words: "10,000 test XLM". */
function balanceWords(balance: string, locale: Locale): string {
  const stroops = balanceToStroops(balance);
  const readable = stroops === null ? balance : formatDecimal(formatTestMoney(stroops), locale);
  return t('stellar.testMoney', locale, { amount: readable });
}

/**
 * A line set apart with a mark beside it: something that went wrong (`bad`),
 * something that went through (`good`), or something to know first (`plain`).
 * The words inside keep their own element, with its own role. A plain note
 * may bring a mark of its own (`mark`); without one it shows the mark for
 * "open this in a browser".
 */
export function Note(props: { readonly tone: 'bad' | 'good' | 'plain'; readonly mark?: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="circle-note" data-tone={props.tone}>
      {props.tone === 'good' ? <CircleCheck aria-hidden="true" /> : null}
      {props.tone === 'bad' ? <CircleAlert aria-hidden="true" /> : null}
      {props.tone === 'plain' ? (props.mark ?? <MonitorUp aria-hidden="true" />) : null}
      <div className="circle-note-body">{props.children}</div>
    </div>
  );
}

/** One button's wait (`wallet-wait.ts`): followed while the button is on the page, ended however its work ends. */
export function useWait() {
  const [wait, setWait] = useState<ChangeWait | null>(null);
  const [watch] = useState(() => watchChanges(setWait));
  useEffect(() => {
    watch.start();
    return watch.stop;
  }, [watch]);
  return { wait, run: watch.run };
}

/**
 * A wallet button: its own words at rest; while it works, a working mark and
 * its busy words instead, and under it the lines about Varial.
 */
export function WaitButton(props: {
  readonly wait: ChangeWait | null;
  readonly locale: Locale;
  /** Whether the button rests, as it does while anything on the page is underway. */
  readonly busy: boolean;
  readonly variant?: 'outline' | 'destructive';
  readonly size?: 'sm';
  readonly onClick?: () => void;
  readonly children: ReactNode;
}) {
  const view = waitView(props.wait, props.locale);
  return (
    <div className="flex flex-col items-start">
      <Button className={props.size === 'sm' ? 'circle-button-small' : undefined} disabled={props.busy} onClick={props.onClick} size={props.size} variant={props.variant}>
        {view.working ? (
          <Spinner
            aria-hidden="true"
            aria-label={undefined}
            className="motion-reduce:animate-none"
            data-icon="inline-start"
            role={undefined}
          />
        ) : null}
        {view.step ?? props.children}
      </Button>
      <div aria-atomic="false" role="status">
        {view.lines.map((line) => (
          <p className="m-0 mt-2 text-sm text-muted-foreground" key={line}>
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}

/** How a step ended: its words, and outside Tellop's preview a link to see it on Stellar Expert. */
export function OutcomeLine({ outcome, locale }: { readonly outcome: Outcome | null; readonly locale: Locale }) {
  if (outcome === null) return null;
  const link = outcome.hash !== null && !insideTellopPreview() ? explorerTxUrl(outcome.hash) : null;
  return (
    <Note tone={outcome.ok ? 'good' : 'bad'}>
      {outcome.ok ? (
        <p className="m-0" role="status">
          {outcome.words}
        </p>
      ) : (
        <p className="m-0" role="alert">
          {outcome.words}
        </p>
      )}
      {link === null ? null : (
        <a className="circle-link" href={link} rel="noopener noreferrer" target="_blank">
          {t('wallet.seeOnExplorer', locale)}
        </a>
      )}
    </Note>
  );
}

/** Finds out about the person's wallet, and holds it for {@link WalletCard} and for the app's own part. */
export function useWallet(locale: Locale): WalletHold {
  const [wallet, setWallet] = useState<Wallet>({ kind: 'checking' });
  const [balance, setBalance] = useState<Balance>({ kind: 'reading' });
  const [fundingProblem, setFundingProblem] = useState<StellarProblem | null>(null);
  const [fundingOutcome, setFundingOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const connectWait = useWait();
  const fundingWait = useWait();
  const balanceTurn = useRef(0);

  // As the page loads: only whether a wallet can be here (`lookForWallet`). Nothing connects until a press.
  useEffect(() => {
    let wanted = true;
    void lookForWallet().then((found) => {
      if (wanted) setWallet(found);
    });
    return () => {
      wanted = false;
    };
  }, []);

  const readBalance = useCallback((address: string, keep: boolean) => {
    balanceTurn.current += 1;
    const turn = balanceTurn.current;
    if (!keep) setBalance({ kind: 'reading' });
    void balanceOf(address).then((next) => {
      if (turn === balanceTurn.current) setBalance(next);
    });
  }, []);

  const connect = () => {
    void (async () => {
      const before = wallet;
      setWallet(whileConnecting(before));
      setFundingProblem(null);
      setFundingOutcome(null);
      const next = await connectWait.run((onStage) => {
        onStage('connecting');
        return connectFrom(before);
      }, setBusy);
      setWallet(next);
      if (connectedNow(next)) readBalance(next.address, false);
    })();
  };

  const getTestMoney = (address: string) => {
    void (async () => {
      setFundingProblem(null);
      const answer = await fundingWait.run((onStage) => {
        onStage('funding');
        return askForTestMoney(address);
      }, setBusy);
      setFundingProblem(answer.ok ? null : answer.reason);
      if (!answer.ok) return;
      if (answer.state === 'funded') setFundingOutcome({ ok: true, hash: answer.hash, words: t('wallet.funded', locale) });
      readBalance(address, true);
    })();
  };

  return {
    wallet,
    balance,
    busy,
    setBusy,
    connectWait: connectWait.wait,
    fundingWait: fundingWait.wait,
    fundingProblem,
    fundingOutcome,
    connect,
    getTestMoney,
    readBalance,
  };
}

/**
 * The wallet card. `intro` is the line under its title until a wallet is
 * connected; `children` draws the app's own part for a connected wallet that
 * holds test XLM, first in the card, and is handed that wallet's address.
 */
export function WalletCard(props: {
  readonly locale: Locale;
  readonly hold: WalletHold;
  readonly intro: string;
  readonly className?: string;
  readonly children?: (address: string) => ReactNode;
}) {
  const { locale, hold } = props;
  const { wallet, balance } = hold;

  return (
    <Card className={props.className} data-stellar-wallet-panel="">
      <CardHeader>
        <CardTitle className="circle-wallet-title">
          <span aria-hidden="true" className="circle-coin">
            <WalletIcon />
          </span>
          {t('wallet.title', locale)}
        </CardTitle>
        {/* The line asks for a connection, so a connected wallet does not read it. */}
        {wallet.kind === 'connected' ? null : <CardDescription>{props.intro}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {wallet.kind === 'checking' ? (
          <p className="circle-waiting" role="status">
            <Spinner aria-hidden="true" aria-label={undefined} className="motion-reduce:animate-none" role={undefined} />
            {t('wallet.checking', locale)}
          </p>
        ) : null}

        {wallet.kind === 'preview' ? (
          <Note tone="plain">
            <p className="m-0">{problemWords('open-in-browser', locale)}</p>
          </Note>
        ) : null}

        {wallet.kind === 'missing' ? (
          <div className="flex flex-col items-start gap-4">
            <p className="m-0">{problemWords('wallet-missing', locale)}</p>
            <div className="flex flex-wrap items-center gap-4">
              <Button className="circle-button-resting" disabled>
                {t('wallet.connect', locale)}
              </Button>
              <a className="circle-link-pill" href={VARIAL_SITE} rel="noopener noreferrer" target="_blank">
                {t('wallet.getFreighter', locale)}
                <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : null}

        {wallet.kind === 'ready' || wallet.kind === 'connecting' ? (
          <div className="flex flex-col items-start gap-3">
            {wallet.kind === 'ready' && wallet.problem !== null ? (
              <Note tone="bad">
                <p className="m-0" role="alert">
                  {problemWords(wallet.problem, locale)}
                </p>
              </Note>
            ) : null}
            <WaitButton busy={wallet.kind === 'connecting' || hold.busy} locale={locale} onClick={hold.connect} wait={hold.connectWait}>
              {t('wallet.connect', locale)}
            </WaitButton>
          </div>
        ) : null}

        {wallet.kind === 'wrong-network' ? (
          <div className="flex flex-col items-start gap-3">
            <p className="m-0 text-sm text-muted-foreground" title={wallet.address}>
              {t('wallet.address', locale)}: {shortAddress(wallet.address)}
            </p>
            <Note tone="bad">
              <p className="m-0" role="alert">
                {t('wallet.wrongNetwork', locale)}
              </p>
            </Note>
            <WaitButton busy={wallet.busy || hold.busy} locale={locale} onClick={hold.connect} variant="outline" wait={hold.connectWait}>
              {t('wallet.checkAgain', locale)}
            </WaitButton>
          </div>
        ) : null}

        {wallet.kind === 'connected' ? (
          <>
            {/* The app's own part comes first: what this wallet may do now is what its person came for. */}
            {balance.kind === 'funded' && props.children !== undefined ? props.children(wallet.address) : null}

            <dl className="circle-wallet-facts">
              <dt>{t('wallet.address', locale)}</dt>
              <dd title={wallet.address}>{shortAddress(wallet.address)}</dd>
              <dt>{t('wallet.balance', locale)}</dt>
              <dd>
                {balance.kind === 'funded' ? balanceWords(balance.testMoney, locale) : null}
                {balance.kind === 'not-funded' ? balanceWords('0', locale) : null}
                {balance.kind === 'reading' ? (
                  <span className="text-muted-foreground" role="status">
                    {t('wallet.balanceReading', locale)}
                  </span>
                ) : null}
              </dd>
            </dl>

            <OutcomeLine locale={locale} outcome={hold.fundingOutcome} />

            {balance.kind === 'not-funded' ? (
              <div className="flex flex-col items-start gap-3">
                <p className="m-0">{problemWords('not-funded', locale)}</p>
                {hold.fundingProblem === null ? null : (
                  <Note tone="bad">
                    <p className="m-0" role="alert">
                      {problemWords(hold.fundingProblem, locale)}
                    </p>
                  </Note>
                )}
                <WaitButton busy={hold.busy} locale={locale} onClick={() => hold.getTestMoney(wallet.address)} wait={hold.fundingWait}>
                  {t('wallet.getTestMoney', locale)}
                </WaitButton>
              </div>
            ) : null}

            {balance.kind === 'problem' ? (
              <div className="flex flex-col items-start gap-3">
                <Note tone="bad">
                  <p className="m-0" role="alert">
                    {problemWords(balance.reason, locale)}
                  </p>
                </Note>
                <Button className="circle-button-small" disabled={hold.busy} onClick={() => hold.readBalance(wallet.address, false)} variant="outline">
                  {t('wallet.tryAgain', locale)}
                </Button>
              </div>
            ) : null}

            <div className="circle-wallet-other">
              {/* A try to change wallets that did not go ahead: this wallet stayed connected. */}
              {wallet.problem === undefined || wallet.problem === null ? null : (
                <Note tone="bad">
                  <p className="m-0" role="alert">
                    {problemWords(wallet.problem, locale)}
                  </p>
                </Note>
              )}
              <WaitButton busy={hold.busy} locale={locale} onClick={hold.connect} size="sm" variant="outline" wait={hold.connectWait}>
                {t('wallet.useAnother', locale)}
              </WaitButton>
              <p className="m-0 text-sm text-muted-foreground">{t('wallet.useAnotherHint', locale)}</p>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
