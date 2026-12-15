/**
 * What the wallet card asks of Varial and of the network, and when. Plain code
 * with no React in it, so that a test can run it and see every call it makes
 * (`tests/circle-live.test.mjs`). `wallet-card.tsx` only joins it to the page's
 * state.
 *
 * The rules it keeps (`AGENTS.md`, rule 3 and section 11):
 *  - As the page loads, the one wallet call is `freighterStatus()`, and only
 *    its `available` is used. Inside Tellop's preview, where no wallet can
 *    run, not even that is asked.
 *  - Varial is asked to connect only when the person presses a button.
 *  - A wallet's test XLM is read only for a wallet that the person connected.
 *  - Free test XLM is asked for only on a press.
 */

import { connectWallet, freighterStatus, insideTellopPreview } from '../lib/stellar/freighter.ts';
import type { ConnectResult, WalletStatus } from '../lib/stellar/freighter.ts';
import { fundWithTestMoney } from '../lib/stellar/friendbot.ts';
import type { FundResult } from '../lib/stellar/friendbot.ts';
import { loadBalances } from '../lib/stellar/horizon.ts';
import type { BalancesResult } from '../lib/stellar/horizon.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';

/** The person's wallet, as far as the page has found out. */
export type Wallet =
  /** Not looked yet: the first paint, on the server and in the browser alike. */
  | { readonly kind: 'checking' }
  /** Inside Tellop's preview, where no wallet can run. */
  | { readonly kind: 'preview' }
  /** No Varial in this browser. */
  | { readonly kind: 'missing' }
  /** Varial is here; the person has not connected it on this visit. */
  | { readonly kind: 'ready'; readonly problem: StellarProblem | null }
  /** Waiting for the person to answer Varial. */
  | { readonly kind: 'connecting' }
  | { readonly kind: 'wrong-network'; readonly address: string; readonly busy: boolean }
  /** `problem`: why a try to change to another wallet did not go ahead; this wallet stayed connected. */
  | { readonly kind: 'connected'; readonly address: string; readonly problem?: StellarProblem | null };

/** The connected wallet's test XLM. */
export type Balance =
  | { readonly kind: 'reading' }
  | { readonly kind: 'not-funded' }
  | { readonly kind: 'funded'; readonly testMoney: string }
  | { readonly kind: 'problem'; readonly reason: StellarProblem };

/** The calls of `lib/stellar/` that the wallet card makes. A test hands in its own. */
export type WalletCalls = {
  readonly insideTellopPreview: () => boolean;
  readonly freighterStatus: () => Promise<WalletStatus>;
  readonly connectWallet: () => Promise<ConnectResult>;
  readonly loadBalances: (address: string) => Promise<BalancesResult>;
  readonly fundWithTestMoney: (address: string) => Promise<FundResult>;
};

const THE_LIBRARY: WalletCalls = Object.freeze({
  insideTellopPreview,
  freighterStatus,
  connectWallet,
  loadBalances: (address: string) => loadBalances(address),
  fundWithTestMoney: (address: string) => fundWithTestMoney(address),
});

/**
 * As the page loads: whether a wallet can be here at all. It asks Varial only
 * whether it is in this browser, and the network nothing. It never connects.
 */
export async function lookForWallet(calls: WalletCalls = THE_LIBRARY): Promise<Wallet> {
  if (calls.insideTellopPreview()) return { kind: 'preview' };
  const status = await calls.freighterStatus();
  return status.available ? { kind: 'ready', problem: null } : { kind: 'missing' };
}

/** What the card shows while Varial is asked: a wallet that is connected stays on screen until the answer. */
export function whileConnecting(before: Wallet): Wallet {
  if (before.kind === 'wrong-network') return { ...before, busy: true };
  if (before.kind === 'connected') return { kind: 'connected', address: before.address, problem: null };
  return { kind: 'connecting' };
}

/**
 * The wallet after Varial answered. `before` is the wallet the page held when
 * the person pressed: if they then said no, or Varial failed, a wallet that
 * was connected stays connected, with the reason beside it.
 */
export function afterConnect(answer: ConnectResult, before: Wallet): Wallet {
  if (answer.ok) return { kind: 'connected', address: answer.address, problem: null };
  if (answer.reason === 'wrong-network') return { kind: 'wrong-network', address: answer.address, busy: false };
  if (answer.reason === 'wallet-missing') return { kind: 'missing' };
  if (answer.reason === 'open-in-browser') return { kind: 'preview' };
  if (before.kind === 'connected') return { kind: 'connected', address: before.address, problem: answer.reason };
  return { kind: 'ready', problem: answer.reason };
}

/** The person pressed Connect, "Check again" or "Use another wallet": asks Varial, and answers the wallet the page holds next. */
export async function connectFrom(before: Wallet, calls: WalletCalls = THE_LIBRARY): Promise<Wallet> {
  return afterConnect(await calls.connectWallet(), before);
}

/** Whether `next`, the wallet after a press, is newly connected, so that its test XLM is read now. */
export function connectedNow(next: Wallet): next is Extract<Wallet, { kind: 'connected' }> {
  return next.kind === 'connected' && (next.problem ?? null) === null;
}

/** The test XLM of `address`, a wallet that the person connected: one reading. */
export async function balanceOf(address: string, calls: WalletCalls = THE_LIBRARY): Promise<Balance> {
  const answer = await calls.loadBalances(address);
  if (!answer.ok) return { kind: 'problem', reason: answer.reason };
  return answer.state === 'funded' ? { kind: 'funded', testMoney: answer.testMoney } : { kind: 'not-funded' };
}

/** The person pressed "Get test XLM": asks the test network for free test XLM for `address`. */
export function askForTestMoney(address: string, calls: WalletCalls = THE_LIBRARY): Promise<FundResult> {
  return calls.fundWithTestMoney(address);
}
