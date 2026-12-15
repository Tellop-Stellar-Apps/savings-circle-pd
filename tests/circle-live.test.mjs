/**
 * What the savings circle's page asks of the network and of the wallet, and
 * when: `app/circle-live.ts` and `app/wallet-live.ts`, run against the
 * stand-in network of `tests/fixtures/stellar/fake-network.mjs` with every
 * request counted.
 *
 * Held here: before the circle is published nothing is asked at all; as the
 * page loads a published circle is read exactly once, however often the page
 * is put up while that reading is underway; nothing is ever read on a timer;
 * "Read again" reads once and shows only the newest answer; a step is made
 * once, for the connected wallet, and the circle is read once more after it
 * went through, after the contract refused it and after the network failed it,
 * but not after the person said no; looking for the wallet as the page loads
 * asks only whether Varial is here, and inside Tellop's preview not even
 * that; nothing connects, reads a balance or asks for test XLM without a
 * press; and a wallet stays connected when a change to another one is
 * declined.
 *
 * The drawing files cannot be run here with their effects (there is no
 * browser), so the last test reads them: they make none of these calls
 * themselves and set no timer, so everything they ask goes through the code
 * that the tests above run.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, mock, test } from 'node:test';

import { StrKey, xdr } from '@stellar/stellar-sdk';

import { NOTHING_READ, followCircle, readsAfter } from '../app/circle-live.ts';
import { afterConnect, askForTestMoney, balanceOf, connectFrom, connectedNow, lookForWallet, whileConnecting } from '../app/wallet-live.ts';
import { doCircleCall, readCircle } from '../lib/stellar/circle.ts';
import { connectWallet, freighterStatus, insideTellopPreview } from '../lib/stellar/freighter.ts';
import { fundWithTestMoney } from '../lib/stellar/friendbot.ts';
import { loadBalances } from '../lib/stellar/horizon.ts';

import {
  CONTRACT_ID,
  ENDPOINTS,
  WALLET,
  captureConsole,
  horizonAccount,
  horizonNotFound,
  installFakeNetwork,
  invocationOf,
  ledgerEntriesForAccount,
  readBack,
  scAddress,
  scBool,
  scI128,
  scState,
  scU64,
  simulationError,
  simulationSuccess,
  sourceAccountSignatureEntry,
  testAccount,
} from './fixtures/stellar/fake-network.mjs';

/*
 * The page's own clock stands still in this file: a timer that the code under
 * test sets never fires by itself, and only the test about timers moves the
 * clock. So a timer set by mistake shows as a failed test there, never as a
 * test run that cannot end.
 */
mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
after(() => mock.timers.reset());

const ME = WALLET.publicKey();
const [ADA, BORA] = [11, 12].map((fill) => testAccount(fill).publicKey());
const XLM = BigInt(10_000_000);
const NOW = 1_800_000_000;

/* ------------------------------------------------------------------------ */
/* The stand-ins                                                            */
/* ------------------------------------------------------------------------ */

/** The library's own calls, sent to the stand-in network. */
const LIBRARY = Object.freeze({
  readCircle: (contractId) => readCircle(contractId, ENDPOINTS),
  doCircleCall: (contractId, wallet, call, onStep) => doCircleCall(contractId, wallet, call, onStep, ENDPOINTS),
});

async function withNetwork(check) {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    await check(network);
  } finally {
    quiet.restore();
    network.restore();
  }
  assert.deepEqual(quiet.seen, [], 'nothing was written to the console');
  assert.deepEqual(network.unexpected, [], 'every request went to an address the stand-in answers');
}

/** Lets every answer that is on its way arrive. */
async function settle() {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

const scU32 = (value) => xdr.ScVal.scvU32(value);

function scStruct(fields) {
  return xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((name) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: fields[name] })),
  );
}

/** A circle of two in round `round`, as the contract answers it. */
function circleAnswer(round = 1) {
  const member = (wallet) => scStruct({ wallet: scAddress(wallet), paid: scBool(false), taken_back: scBool(false) });
  return scStruct({
    organizer: scAddress(ADA),
    money_contract: scAddress(StrKey.encodeContract(Buffer.alloc(32, 7))),
    contribution: scI128(BigInt(10) * XLM),
    member_count: scU32(2),
    round_days: scU32(1),
    stage: scState('Running'),
    round: scU32(round),
    round_ends: scU64(NOW + 86_400),
    time_now: scU64(NOW),
    members: xdr.ScVal.scvVec([member(ADA), member(BORA)]),
  });
}

/** Answers every reading of the circle: round 1 the first time, round 2 from then on. Counts the readings. */
function answerReadings(network) {
  const count = { readings: 0 };
  network.rpc('simulateTransaction', () => {
    count.readings += 1;
    return simulationSuccess(circleAnswer(count.readings === 1 ? 1 : 2));
  });
  return count;
}

/** A circle followed for a page, with everything it showed kept in order. */
function follow(contractId, calls = LIBRARY) {
  const shown = [];
  const circle = followCircle(contractId, (now) => shown.push(now), calls);
  return { circle, shown, last: () => shown[shown.length - 1] ?? NOTHING_READ };
}

/** A step that ends with `answer`, with every call of it recorded. */
function stepsEnding(answer) {
  const made = [];
  return {
    made,
    calls: {
      readCircle: LIBRARY.readCircle,
      doCircleCall: async (contractId, wallet, call, onStep) => {
        made.push({ contractId, wallet, call });
        onStep('preparing');
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
}

const HASH = 'ab'.repeat(32);

/* ------------------------------------------------------------------------ */
/* The circle                                                               */
/* ------------------------------------------------------------------------ */

test('before the circle is published nothing is asked: not as the page loads, not on a press', async () => {
  await withNetwork(async (network) => {
    const made = stepsEnding({ ok: true, hash: HASH });
    const { circle, shown } = follow(null, made.calls);
    circle.load();
    circle.load();
    circle.readAgain();
    assert.deepEqual(await circle.step(ME, 'join', () => {}), { ok: false, reason: 'unexpected-answer', hash: null });
    await settle();
    assert.deepEqual(network.requests, [], 'the network was asked something before publishing');
    assert.deepEqual(made.made, [], 'a step was made with no circle to make it on');
    assert.deepEqual(shown, [], 'the page was told something although nothing was read');
  });
});

test('as the page loads, a published circle is read exactly once, however often the page is put up meanwhile', async () => {
  await withNetwork(async (network) => {
    const count = answerReadings(network);
    const { circle, shown, last } = follow(CONTRACT_ID);
    assert.deepEqual(network.requests, [], 'following a circle asks nothing by itself');
    // React puts a new page up twice while the app is built: the second time finds the reading underway.
    circle.load();
    circle.load();
    circle.load();
    assert.deepEqual(shown, [{ reading: null, readingNow: true }]);
    await settle();
    assert.equal(count.readings, 1);
    assert.equal(network.requests.length, 1, 'the page load asked the network more than its one reading');
    assert.equal(last().readingNow, false);
    assert.equal(last().reading.ok, true);
    assert.equal(last().reading.circle.round, 1);
    assert.equal(shown.length, 2);
  });
});

test('nothing is read on a timer: an hour after the page loaded, the one reading is still the only request', async () => {
  await withNetwork(async (network) => {
    const count = answerReadings(network);
    const { circle, shown } = follow(CONTRACT_ID);
    circle.load();
    await settle();
    assert.equal(count.readings, 1);
    // After a step too: one more reading, and then silence.
    const after = follow(CONTRACT_ID, stepsEnding({ ok: true, hash: HASH }).calls);
    await after.circle.step(ME, 'pay', () => {});
    await settle();
    assert.equal(count.readings, 2);
    // An hour passes on the page's clock (see the top of this file).
    mock.timers.tick(60 * 60 * 1000);
    await settle();
    assert.equal(count.readings, 2, 'something read the circle again by itself');
    assert.equal(network.requests.length, 2);
    assert.equal(shown.length, 2, 'the page was told something by itself');
  });
});

test('"Read again" reads once, keeps a circle on screen meanwhile, and shows only the newest answer', async () => {
  await withNetwork(async (network) => {
    const count = answerReadings(network);
    const { circle, shown, last } = follow(CONTRACT_ID);
    circle.load();
    await settle();
    circle.readAgain();
    // The circle that was read stays on screen while the next reading is underway.
    assert.equal(last().readingNow, true);
    assert.equal(last().reading.circle.round, 1);
    await settle();
    assert.equal(count.readings, 2);
    assert.deepEqual([last().readingNow, last().reading.circle.round], [false, 2]);
    assert.equal(shown.length, 4);
  });
  // A reading that failed is not kept on screen while the next one runs.
  const failing = follow(CONTRACT_ID, { readCircle: async () => ({ ok: false, reason: 'busy' }), doCircleCall: LIBRARY.doCircleCall });
  failing.circle.load();
  await settle();
  assert.deepEqual(failing.last(), { reading: { ok: false, reason: 'busy' }, readingNow: false });
  failing.circle.readAgain();
  assert.deepEqual(failing.last(), { reading: null, readingNow: true });
  await settle();
  // Two readings underway at once: only the newer one's answer is shown, whichever arrives last.
  const answers = [];
  const slow = follow(CONTRACT_ID, {
    readCircle: () => new Promise((resolve) => answers.push(resolve)),
    doCircleCall: LIBRARY.doCircleCall,
  });
  slow.circle.load();
  slow.circle.readAgain();
  assert.equal(answers.length, 2);
  answers[1]({ ok: false, reason: 'busy' });
  await settle();
  answers[0]({ ok: false, reason: 'unreachable' });
  await settle();
  assert.deepEqual(slow.last(), { reading: { ok: false, reason: 'busy' }, readingNow: false });
  // A reading that threw is an answer in words, never an error on the page.
  const broken = follow(CONTRACT_ID, { readCircle: () => Promise.reject(new Error('lost')), doCircleCall: LIBRARY.doCircleCall });
  broken.circle.load();
  await settle();
  assert.deepEqual(broken.last(), { reading: { ok: false, reason: 'unexpected-answer' }, readingNow: false });
});

test('a step is made once, for the connected wallet, and the circle is read once more only where the page was behind', async () => {
  const endings = [
    // It went through.
    [{ ok: true, hash: HASH }, 1],
    // The contract said no before anything was signed: another wallet's change came first.
    [{ ok: false, reason: 'call-refused', code: 909, hash: null }, 1],
    // The network refused it after the wallet signed, or has not confirmed it yet.
    [{ ok: false, reason: 'call-refused', code: 911, hash: HASH }, 1],
    [{ ok: false, reason: 'still-pending', hash: HASH }, 1],
    // The person said no in the wallet, no wallet was found, or the network was not reached: nothing changed.
    [{ ok: false, reason: 'declined', hash: null }, 0],
    [{ ok: false, reason: 'wallet-missing', hash: null }, 0],
    [{ ok: false, reason: 'unreachable', hash: null }, 0],
    [{ ok: false, reason: 'needs-another-signature', hash: null }, 0],
  ];
  for (const [answer, readings] of endings) {
    await withNetwork(async (network) => {
      const count = answerReadings(network);
      const made = stepsEnding(answer);
      const { circle, last } = follow(CONTRACT_ID, made.calls);
      const steps = [];
      assert.deepEqual(await circle.step(ME, 'pay', (step) => steps.push(step)), answer);
      await settle();
      assert.deepEqual(made.made, [{ contractId: CONTRACT_ID, wallet: ME, call: 'pay' }], 'the step was not made once, for the connected wallet');
      assert.deepEqual(steps, ['preparing'], 'the page did not hear the step’s progress');
      assert.equal(count.readings, readings, JSON.stringify(answer));
      assert.equal(network.requests.length, readings);
      assert.equal(readsAfter(answer), readings === 1);
      if (readings === 1) assert.equal(last().reading.ok, true);
    });
  }
  // A step that threw ends in words, and reads nothing.
  await withNetwork(async (network) => {
    const { circle } = follow(CONTRACT_ID, stepsEnding(new Error('lost')).calls);
    assert.deepEqual(await circle.step(ME, 'join', () => {}), { ok: false, reason: 'unexpected-answer', hash: null });
    await settle();
    assert.deepEqual(network.requests, []);
  });
});

test('with the library’s own calls: a step the contract refuses is followed by one reading, and one that no wallet signs by none', async () => {
  // The contract says no while the step is prepared (this wallet has already paid): the page was behind, so it reads once more.
  await withNetwork(async (network) => {
    network.rpc('getLedgerEntries', () => ledgerEntriesForAccount(WALLET));
    const simulated = [];
    network.rpc('simulateTransaction', (params) => {
      simulated.push(invocationOf(readBack(params.transaction)).name);
      return simulated.length === 1 ? simulationError('Error(Contract, #909)') : simulationSuccess(circleAnswer(2));
    });
    const { circle, last } = follow(CONTRACT_ID);
    assert.deepEqual(await circle.step(ME, 'pay', () => {}), { ok: false, reason: 'call-refused', code: 909, hash: null });
    await settle();
    assert.deepEqual(simulated, ['pay', 'circle'], 'the refused step was not followed by exactly one reading');
    assert.ok(!network.requests.some((request) => request.json?.method === 'sendTransaction'), 'something was sent');
    assert.equal(last().reading.circle.round, 2);
  });
  // The step is ready for the wallet, and no wallet is here (these checks run in Node): nothing is sent and nothing is read.
  await withNetwork(async (network) => {
    network.rpc('getLedgerEntries', () => ledgerEntriesForAccount(WALLET));
    const simulated = [];
    network.rpc('simulateTransaction', (params) => {
      const { name, args } = invocationOf(readBack(params.transaction));
      simulated.push(name);
      return simulationSuccess(xdr.ScVal.scvVoid(), { authEntries: [sourceAccountSignatureEntry(CONTRACT_ID, name, args)] });
    });
    const { circle, shown } = follow(CONTRACT_ID);
    assert.deepEqual(await circle.step(ME, 'pay', () => {}), { ok: false, reason: 'wallet-missing', hash: null });
    await settle();
    assert.deepEqual(simulated, ['pay']);
    assert.ok(!network.requests.some((request) => request.json?.method === 'sendTransaction'), 'something was sent');
    assert.deepEqual(shown, []);
  });
});

/* ------------------------------------------------------------------------ */
/* The wallet                                                               */
/* ------------------------------------------------------------------------ */

/** Stand-ins for the wallet card's five calls, with every call recorded by name. */
function walletCalls({ preview = false, status = { available: true, connected: false }, connect = { ok: true, address: ME }, balances = null, fund = null } = {}) {
  const made = [];
  return {
    made,
    calls: {
      insideTellopPreview: () => {
        made.push('insideTellopPreview');
        return preview;
      },
      freighterStatus: async () => {
        made.push('freighterStatus');
        return status;
      },
      connectWallet: async () => {
        made.push('connectWallet');
        return connect;
      },
      loadBalances: async (address) => {
        made.push(`loadBalances ${address}`);
        return balances;
      },
      fundWithTestMoney: async (address) => {
        made.push(`fundWithTestMoney ${address}`);
        return fund;
      },
    },
  };
}

test('as the page loads, the wallet is only looked for: nothing connects, and no balance is read', async () => {
  const here = walletCalls();
  assert.deepEqual(await lookForWallet(here.calls), { kind: 'ready', problem: null });
  assert.deepEqual(here.made, ['insideTellopPreview', 'freighterStatus']);

  const none = walletCalls({ status: { available: false } });
  assert.deepEqual(await lookForWallet(none.calls), { kind: 'missing' });
  assert.deepEqual(none.made, ['insideTellopPreview', 'freighterStatus']);

  // A wallet that this app was connected to on an earlier visit is still only "here": the person presses Connect.
  const known = walletCalls({ status: { available: true, connected: true, address: ME, network: 'testnet' } });
  assert.deepEqual(await lookForWallet(known.calls), { kind: 'ready', problem: null });
  assert.deepEqual(known.made, ['insideTellopPreview', 'freighterStatus']);

  // Inside Tellop's preview no wallet can run: Varial is not even asked whether it is here.
  const preview = walletCalls({ preview: true });
  assert.deepEqual(await lookForWallet(preview.calls), { kind: 'preview' });
  assert.deepEqual(preview.made, ['insideTellopPreview']);
});

test('with the library’s own calls, looking for the wallet asks the network nothing', async () => {
  await withNetwork(async (network) => {
    // These checks run in Node, where no Varial can be.
    assert.deepEqual(await lookForWallet(), { kind: 'missing' });
    await settle();
    assert.deepEqual(network.requests, []);
  });
});

test('a press asks Varial once, and a wallet that was connected stays connected when the change is declined', async () => {
  const ready = { kind: 'ready', problem: null };
  const mine = { kind: 'connected', address: ME };
  const table = [
    [{ ok: true, address: BORA }, ready, { kind: 'connected', address: BORA, problem: null }],
    [{ ok: true, address: BORA }, mine, { kind: 'connected', address: BORA, problem: null }],
    [{ ok: false, reason: 'wrong-network', address: BORA }, mine, { kind: 'wrong-network', address: BORA, busy: false }],
    [{ ok: false, reason: 'wallet-missing' }, mine, { kind: 'missing' }],
    [{ ok: false, reason: 'open-in-browser' }, ready, { kind: 'preview' }],
    [{ ok: false, reason: 'declined' }, ready, { kind: 'ready', problem: 'declined' }],
    [{ ok: false, reason: 'wallet-error' }, { kind: 'wrong-network', address: ME, busy: true }, { kind: 'ready', problem: 'wallet-error' }],
    // The person said no in Varial, or Varial failed: nothing happened, so the wallet is still the connected one.
    [{ ok: false, reason: 'declined' }, mine, { kind: 'connected', address: ME, problem: 'declined' }],
    [{ ok: false, reason: 'wallet-error' }, mine, { kind: 'connected', address: ME, problem: 'wallet-error' }],
  ];
  for (const [answer, before, next] of table) {
    assert.deepEqual(afterConnect(answer, before), next, JSON.stringify(answer));
    const asked = walletCalls({ connect: answer });
    assert.deepEqual(await connectFrom(before, asked.calls), next);
    assert.deepEqual(asked.made, ['connectWallet'], 'a press asked more than Varial, or asked it twice');
    // Only a wallet that is newly connected has its test XLM read.
    assert.equal(connectedNow(next), answer.ok, JSON.stringify(answer));
  }
  // While Varial is asked, a connected wallet stays on screen, with no problem from an earlier try.
  assert.deepEqual(whileConnecting({ kind: 'connected', address: ME, problem: 'declined' }), { kind: 'connected', address: ME, problem: null });
  assert.deepEqual(whileConnecting(ready), { kind: 'connecting' });
  assert.deepEqual(whileConnecting({ kind: 'wrong-network', address: ME, busy: false }), { kind: 'wrong-network', address: ME, busy: true });
});

test('a connected wallet’s test XLM is one reading, and free test XLM is one request, each only for the wallet named', async () => {
  const asked = walletCalls({ balances: { ok: true, state: 'funded', address: ME, testMoney: '25.5', others: [] }, fund: { ok: true, state: 'already-funded' } });
  assert.deepEqual(await balanceOf(ME, asked.calls), { kind: 'funded', testMoney: '25.5' });
  assert.deepEqual(await askForTestMoney(ME, asked.calls), { ok: true, state: 'already-funded' });
  assert.deepEqual(asked.made, [`loadBalances ${ME}`, `fundWithTestMoney ${ME}`]);

  const library = { insideTellopPreview, freighterStatus, connectWallet, loadBalances: (address) => loadBalances(address, ENDPOINTS), fundWithTestMoney: (address) => fundWithTestMoney(address, ENDPOINTS) };
  await withNetwork(async (network) => {
    network.horizon(`accounts/${ME}`, () => horizonAccount(WALLET, { testMoney: '9.9999999' }));
    assert.deepEqual(await balanceOf(ME, library), { kind: 'funded', testMoney: '9.9999999' });
    assert.equal(network.requests.length, 1);
  });
  await withNetwork(async (network) => {
    // A wallet the network has never seen holds nothing yet: an ordinary state.
    network.horizon(`accounts/${ME}`, () => horizonNotFound());
    assert.deepEqual(await balanceOf(ME, library), { kind: 'not-funded' });
  });
  await withNetwork(async (network) => {
    assert.deepEqual(await balanceOf('not an address', library), { kind: 'problem', reason: 'invalid-address' });
    assert.deepEqual(network.requests, []);
  });
});

/* ------------------------------------------------------------------------ */
/* The files that draw                                                      */
/* ------------------------------------------------------------------------ */

/** The names a drawing file may take from `lib/stellar/` as more than a type: none of them asks the network or the wallet anything. */
const ASKS_NOTHING = new Set(['CIRCLE_LIMITS', 'TEST_MONEY_CONTRACT', 'balanceToStroops', 'explorerTxUrl', 'formatTestMoney', 'insideTellopPreview', 'loadContractRecord']);

/** A file's code with its comments taken out. */
function codeOf(file) {
  return readFileSync(new URL(`../app/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** What `code` takes from `lib/stellar/` as more than a type. */
function takenFromTheLibrary(code) {
  const names = [];
  for (const [, type, list, from] of code.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g)) {
    if (type !== undefined || !from.includes('lib/stellar/')) continue;
    for (const name of list.split(',').map((part) => part.trim()).filter((part) => part !== '' && !part.startsWith('type '))) names.push(name);
  }
  return names;
}

test('the files that draw make no call to the network or the wallet themselves, and set no timer', () => {
  const asks = (code) => takenFromTheLibrary(code).filter((name) => !ASKS_NOTHING.has(name));
  const timers = (code) => code.match(/\b(?:setInterval|setTimeout|requestAnimationFrame|fetch|XMLHttpRequest|WebSocket|EventSource)\b/g) ?? [];
  for (const file of ['page.tsx', 'circle-area.tsx', 'circle-screen.tsx', 'circle-ring.tsx', 'circle-guide.tsx', 'circle-copy.tsx', 'wallet-card.tsx', 'circle-view.ts', 'circle-words.ts']) {
    const code = codeOf(file);
    assert.deepEqual(asks(code), [], `${file} takes a call from lib/stellar/ that asks the network or the wallet`);
    assert.deepEqual(timers(code), [], `${file} sets a timer or reaches the network by itself`);
    assert.ok(!/from\s+'@stellar\//.test(code), `${file} uses Stellar's packages directly`);
  }
  // The two files run above are where those calls live, and they set no timer either.
  assert.deepEqual(asks(codeOf('circle-live.ts')).sort(), ['doCircleCall', 'readCircle']);
  assert.deepEqual(asks(codeOf('wallet-live.ts')).sort(), ['connectWallet', 'freighterStatus', 'fundWithTestMoney', 'loadBalances']);
  assert.deepEqual(timers(codeOf('circle-live.ts')), []);
  assert.deepEqual(timers(codeOf('wallet-live.ts')), []);
  // Without these, a reader that could never find anything would pass as well as one that works.
  const planted = "import { readCircle } from '../lib/stellar/circle.ts';\nimport type { Circle } from '../lib/stellar/circle.ts';\nsetInterval(() => readCircle(''), 1000);";
  assert.deepEqual(asks(planted), ['readCircle']);
  assert.deepEqual(timers(planted), ['setInterval']);
});
