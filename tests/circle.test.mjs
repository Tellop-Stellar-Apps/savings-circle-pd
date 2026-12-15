/**
 * The app's calls to its savings circle contract (`lib/stellar/circle.ts`),
 * against the stand-in RPC service of `tests/fixtures/stellar/fake-network.mjs`.
 *
 * Held here: the circle is one read-only read of exactly `circle`, with no
 * arguments; its answer is read at each stage of a circle's life, and checked
 * for its shape, each limit exactly on it and one past it, and for the states
 * the contract never reaches; a circle that no longer answers is named as such;
 * each of the six changes is exactly the contract's call with its arguments,
 * prepared for the wallet that signs; the contract's refusals 903 to 915 come
 * back with their number before anything is signed; a start from a wallet that
 * is not the organizer is `needs-another-signature`; and a sent change keeps
 * its reference only where it is, or may be, on the network.
 *
 * Nothing reaches the network, and nothing is written to the console.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Address, StrKey, xdr } from '@stellar/stellar-sdk';

import {
  CIRCLE_LIMITS,
  circleFromAnswer,
  doCircleCall,
  prepareCircleCall,
  readCircle,
  sendSignedCircleCall,
} from '../lib/stellar/circle.ts';
import { READ_ONLY_SOURCE } from '../lib/stellar/fundraiser.ts';
import {
  CONTRACT_ID,
  ENDPOINTS,
  FRIEND,
  WALLET,
  captureConsole,
  diagnosticContractError,
  installFakeNetwork,
  invocationOf,
  ledgerEntriesForAccount,
  noLedgerEntries,
  readBack,
  scAddress,
  scBool,
  scI128,
  scState,
  scU64,
  sendAnswer,
  signAs,
  simulationError,
  simulationSuccess,
  sorobanData,
  sourceAccountSignatureEntry,
  testAccount,
  transactionAnswer,
} from './fixtures/stellar/fake-network.mjs';

const ORGANIZER = WALLET.publicKey();
const AYSE = FRIEND.publicKey();
const ELIF = testAccount(4).publicKey();
const ZEYNEP = testAccount(5).publicKey();
/** A stand-in for the test money's contract. */
const MONEY = StrKey.encodeContract(Buffer.alloc(32, 7));

const XLM = BigInt(10_000_000);
const DAY = 86_400;
/** The network's clock at each reading, in seconds. */
const NOW = 1_800_000_000;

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

const xdrOf = (values) => values.map((value) => value.toXDR('base64'));
const scU32 = (value) => xdr.ScVal.scvU32(value);

/* ------------------------------------------------------------------------ */
/* The contract's answer, as the network gives it                           */
/* ------------------------------------------------------------------------ */

/** A struct, as the contract answers one: a map from each field's name, in the names' order. */
function scStruct(fields) {
  return xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((name) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: fields[name] })),
  );
}

const scMember = (wallet, paid = false, takenBack = false) =>
  scStruct({ wallet: scAddress(wallet), paid: scBool(paid), taken_back: scBool(takenBack) });

const scMembers = (...members) => xdr.ScVal.scvVec(members);

/**
 * A circle of three with a contribution of 10 test XLM and rounds of 7 days,
 * in round 2: Ayşe (whose turn was round 1) and Elif have paid, Zeynep has
 * not. `overrides` replaces fields; a field set to `undefined` is left out.
 */
function circleAnswer(overrides = {}) {
  const fields = {
    organizer: scAddress(ORGANIZER),
    money_contract: scAddress(MONEY),
    contribution: scI128(BigInt(10) * XLM),
    member_count: scU32(3),
    round_days: scU32(7),
    stage: scState('Running'),
    round: scU32(2),
    round_ends: scU64(NOW + 3 * DAY),
    time_now: scU64(NOW),
    members: scMembers(scMember(AYSE, true), scMember(ELIF, true), scMember(ZEYNEP)),
    ...overrides,
  };
  for (const name of Object.keys(fields)) if (fields[name] === undefined) delete fields[name];
  return scStruct(fields);
}

/** The same circle, as the library reads it. */
function circleRead(overrides = {}) {
  return {
    organizer: ORGANIZER,
    moneyContract: MONEY,
    contribution: BigInt(10) * XLM,
    memberCount: 3,
    roundDays: 7,
    stage: 'running',
    round: 2,
    roundEnds: NOW + 3 * DAY,
    timeNow: NOW,
    members: [
      { wallet: AYSE, paid: true, takenBack: false },
      { wallet: ELIF, paid: true, takenBack: false },
      { wallet: ZEYNEP, paid: false, takenBack: false },
    ],
    ...overrides,
  };
}

/** Answers each read-only simulation with `answer`, and records what was asked. */
function answerReads(network, answer) {
  const asked = [];
  network.rpc('simulateTransaction', (params) => {
    const simulated = readBack(params.transaction);
    asked.push({ source: simulated.source, signatures: simulated.signatures.length, ...invocationOf(simulated) });
    return typeof answer === 'function' ? answer() : simulationSuccess(answer);
  });
  return asked;
}

async function readAnswer(answer) {
  let reading;
  await withNetwork(async (network) => {
    answerReads(network, answer);
    reading = await readCircle(CONTRACT_ID, ENDPOINTS);
  });
  return reading;
}

/* ------------------------------------------------------------------------ */
/* Reading the circle                                                       */
/* ------------------------------------------------------------------------ */

test('the circle is one read-only read of the contract’s circle call, with no arguments', async () => {
  await withNetwork(async (network) => {
    const asked = answerReads(network, circleAnswer());
    assert.deepEqual(await readCircle(CONTRACT_ID, ENDPOINTS), { ok: true, circle: circleRead() });
    assert.equal(asked.length, 1);
    assert.equal(network.requests.length, 1);
    const [call] = asked;
    assert.equal(call.contract, CONTRACT_ID);
    assert.equal(call.name, 'circle');
    assert.deepEqual(call.args, []);
    assert.equal(call.source, READ_ONLY_SOURCE, 'a read is never sent from a person’s wallet');
    assert.equal(call.signatures, 0);
  });
});

test('the answer is read at each stage of a circle’s life', async () => {
  const nobody = [
    { wallet: AYSE, paid: false, takenBack: false },
    { wallet: ELIF, paid: false, takenBack: false },
    { wallet: ZEYNEP, paid: false, takenBack: false },
  ];
  const stages = [
    // Just published: nobody has joined.
    [
      { stage: scState('Joining'), round: scU32(0), round_ends: scU64(0), members: scMembers() },
      { stage: 'joining', round: 0, roundEnds: 0, members: [] },
    ],
    // Two of three places taken.
    [
      { stage: scState('Joining'), round: scU32(0), round_ends: scU64(0), members: scMembers(scMember(AYSE), scMember(ELIF)) },
      { stage: 'joining', round: 0, roundEnds: 0, members: nobody.slice(0, 2) },
    ],
    // Full, and waiting for the organizer to start.
    [
      { stage: scState('Joining'), round: scU32(0), round_ends: scU64(0), members: scMembers(scMember(AYSE), scMember(ELIF), scMember(ZEYNEP)) },
      { stage: 'joining', round: 0, roundEnds: 0, members: nobody },
    ],
    // Round 1 just started, its time still running.
    [
      { round: scU32(1), round_ends: scU64(NOW + 7 * DAY), members: scMembers(scMember(AYSE), scMember(ELIF), scMember(ZEYNEP)) },
      { round: 1, roundEnds: NOW + 7 * DAY, members: nobody },
    ],
    // The last round, fully paid, its time already up: the pot waits to be sent.
    [
      { round: scU32(3), round_ends: scU64(NOW - 60), members: scMembers(scMember(AYSE, true), scMember(ELIF, true), scMember(ZEYNEP, true)) },
      { round: 3, roundEnds: NOW - 60, members: nobody.map((member) => ({ ...member, paid: true })) },
    ],
    // Complete: the last round stays named, and nobody is marked as paid.
    [
      { stage: scState('Complete'), round: scU32(3), members: scMembers(scMember(AYSE), scMember(ELIF), scMember(ZEYNEP)) },
      { stage: 'complete', round: 3, members: nobody },
    ],
    // Ended early in round 2: Ayşe took her payment back, Elif has not yet, Zeynep never paid.
    [
      { stage: scState('Ended'), round_ends: scU64(NOW - DAY), members: scMembers(scMember(AYSE, true, true), scMember(ELIF, true), scMember(ZEYNEP)) },
      {
        stage: 'ended',
        roundEnds: NOW - DAY,
        members: [
          { wallet: AYSE, paid: true, takenBack: true },
          { wallet: ELIF, paid: true, takenBack: false },
          { wallet: ZEYNEP, paid: false, takenBack: false },
        ],
      },
    ],
  ];
  for (const [answer, read] of stages) {
    assert.deepEqual(await readAnswer(circleAnswer(answer)), { ok: true, circle: circleRead(read) });
  }
});

test('the rules are read exactly on each of the contract’s limits, and refused one past them', async () => {
  const twelve = Array.from({ length: 12 }, (_, at) => testAccount(20 + at).publicKey());
  const accepted = [
    [{ contribution: scI128(XLM) }, 'contribution', XLM],
    [{ contribution: scI128(BigInt(500) * XLM) }, 'contribution', BigInt(500) * XLM],
    [{ member_count: scU32(2), round: scU32(2), members: scMembers(scMember(AYSE), scMember(ELIF)) }, 'memberCount', 2],
    [{ member_count: scU32(12), members: scMembers(...twelve.map((wallet) => scMember(wallet))) }, 'memberCount', 12],
    [{ round_days: scU32(1) }, 'roundDays', 1],
    [{ round_days: scU32(7) }, 'roundDays', 7],
    // The last round of a circle of three.
    [{ round: scU32(3) }, 'round', 3],
    // An organizer or a member that is a contract is a shape the contract allows; no wallet ever equals it.
    [{ organizer: scAddress(CONTRACT_ID) }, 'organizer', CONTRACT_ID],
    [{ time_now: scU64(0) }, 'timeNow', 0],
    [{ round_ends: scU64('8640000000000') }, 'roundEnds', 8_640_000_000_000],
  ];
  for (const [override, field, value] of accepted) {
    const reading = await readAnswer(circleAnswer(override));
    assert.equal(reading.ok, true, JSON.stringify(Object.keys(override)));
    assert.equal(reading.circle[field], value);
  }
  assert.equal(CIRCLE_LIMITS.lowestContribution, XLM);
  assert.equal(CIRCLE_LIMITS.highestContribution, BigInt(500) * XLM);

  const refused = [
    { contribution: scI128(XLM - BigInt(1)) },
    { contribution: scI128(BigInt(500) * XLM + BigInt(1)) },
    { contribution: scI128(0) },
    { contribution: scI128(-1) },
    // A `u32` comes back as a number, not a `bigint`: not the contract this page expects, even with a value inside the limits.
    { contribution: scU32(10_000_000) },
    { member_count: scU32(1), round: scU32(1), members: scMembers(scMember(AYSE)) },
    { member_count: scU32(13), members: scMembers(...twelve.map((wallet) => scMember(wallet)), scMember(AYSE)) },
    { member_count: scU64(3) },
    { round_days: scU32(0) },
    { round_days: scU32(8) },
    // One round past the last.
    { round: scU32(4) },
    { round: scU64(2) },
    { round_ends: scU64('8640000000001') },
    { round_ends: scU32(5) },
    { time_now: scI128(-1) },
    { organizer: xdr.ScVal.scvString('the organizer') },
    // The money is always a contract, never a wallet.
    { money_contract: scAddress(AYSE) },
    { stage: scState('Paused') },
    { stage: xdr.ScVal.scvSymbol('Running') },
    { stage: scU32(1) },
    { members: xdr.ScVal.scvVoid() },
    { members: scMembers(scMember(AYSE), scMember(ELIF), scMember(ZEYNEP), scMember(ORGANIZER)) },
    { members: scMembers(scMember(AYSE), scMember(ELIF), scAddress(ZEYNEP)) },
    { members: scMembers(scMember(AYSE), scMember(ELIF), scStruct({ wallet: scAddress(ZEYNEP), paid: scBool(false) })) },
    { members: scMembers(scMember(AYSE), scMember(ELIF), scStruct({ wallet: scAddress(ZEYNEP), paid: scU32(1), taken_back: scBool(false) })) },
    // A field missing, and a field nobody expects.
    { time_now: undefined },
    { pot: scI128(BigInt(30) * XLM) },
  ];
  for (const override of refused) {
    assert.deepEqual(await readAnswer(circleAnswer(override)), { ok: false, reason: 'unexpected-answer' }, JSON.stringify(Object.keys(override)));
  }
  assert.deepEqual(await readAnswer(xdr.ScVal.scvVoid()), { ok: false, reason: 'unexpected-answer' });
  assert.deepEqual(await readAnswer(scMembers(circleAnswer())), { ok: false, reason: 'unexpected-answer' });
});

test('a state the contract never reaches is refused, so the page never draws one', async () => {
  const never = [
    // Joining with a round, a deadline or a payment.
    { stage: scState('Joining'), round: scU32(1), round_ends: scU64(0), members: scMembers(scMember(AYSE)) },
    { stage: scState('Joining'), round: scU32(0), round_ends: scU64(NOW), members: scMembers(scMember(AYSE)) },
    { stage: scState('Joining'), round: scU32(0), round_ends: scU64(0), members: scMembers(scMember(AYSE, true)) },
    // More members than places, while wallets still join.
    { stage: scState('Joining'), round: scU32(0), round_ends: scU64(0), members: scMembers(scMember(AYSE), scMember(ELIF), scMember(ZEYNEP), scMember(ORGANIZER)) },
    // Started with a free place, or with no round.
    { members: scMembers(scMember(AYSE, true), scMember(ELIF, true)) },
    { round: scU32(0) },
    { stage: scState('Complete'), round: scU32(0) },
    { stage: scState('Ended'), members: scMembers(scMember(AYSE), scMember(ELIF)) },
    // A payment taken back while a round runs, or by a member who never paid.
    { members: scMembers(scMember(AYSE, true, true), scMember(ELIF, true), scMember(ZEYNEP)) },
    { stage: scState('Ended'), members: scMembers(scMember(AYSE, true), scMember(ELIF, true), scMember(ZEYNEP, false, true)) },
  ];
  for (const override of never) {
    assert.deepEqual(await readAnswer(circleAnswer(override)), { ok: false, reason: 'unexpected-answer' }, JSON.stringify(Object.keys(override)));
  }
});

test('circleFromAnswer reads the answer as the SDK hands it over, and nothing else', () => {
  // What `readContract` gives for the circle of `circleAnswer()`: plain values, whole numbers as `bigint` where they are 64 bits or more.
  const answer = {
    organizer: ORGANIZER,
    money_contract: MONEY,
    contribution: BigInt(10) * XLM,
    member_count: 3,
    round_days: 7,
    stage: ['Running'],
    round: 2,
    round_ends: BigInt(NOW + 3 * DAY),
    time_now: BigInt(NOW),
    members: [
      { wallet: AYSE, paid: true, taken_back: false },
      { wallet: ELIF, paid: true, taken_back: false },
      { wallet: ZEYNEP, paid: false, taken_back: false },
    ],
  };
  const circle = circleFromAnswer(answer);
  assert.deepEqual(circle, circleRead());
  assert.ok(Object.isFrozen(circle) && Object.isFrozen(circle.members) && Object.isFrozen(circle.members[0]), 'a reading is never changed afterwards');
  const notOne = [null, undefined, 'circle', 7, [], [answer], {}, { ...answer, stage: 'Running' }, { ...answer, round_ends: NOW + 3 * DAY }, { ...answer, round: '2' }];
  for (const value of notOne) assert.equal(circleFromAnswer(value), null);
});

test('a circle that no longer answers is named as such, and so is a network that cannot be reached', async () => {
  // The test network was cleared: the contract is gone.
  assert.deepEqual(await readAnswer(() => simulationError('Error(Storage, MissingValue)')), { ok: false, reason: 'contract-not-found' });
  assert.deepEqual(await readAnswer(() => Promise.reject(new TypeError('fetch failed'))), { ok: false, reason: 'unreachable' });
  // A refusal with a number of its own: that number travels, never a made-up one.
  assert.deepEqual(await readAnswer(() => simulationError('Error(Contract, #2100)')), { ok: false, reason: 'call-refused', code: 2100 });
  await withNetwork(async (network) => {
    for (const notAContract of [AYSE, '', CONTRACT_ID.toLowerCase(), `${CONTRACT_ID.slice(0, -1)}A`]) {
      assert.deepEqual(await readCircle(notAContract, ENDPOINTS), { ok: false, reason: 'not-a-contract-address' });
    }
    assert.equal(network.requests.length, 0, 'an address that is not a contract’s is refused before the network is asked');
  });
});

/* ------------------------------------------------------------------------ */
/* The six changes                                                          */
/* ------------------------------------------------------------------------ */

/** Answers the wallet's lookup and a successful simulation, recording what was simulated. */
function answerPrepare(network, { wallet = WALLET, signatureEntries, simulate } = {}) {
  const simulated = [];
  network.rpc('getLedgerEntries', () => ledgerEntriesForAccount(wallet));
  network.rpc('simulateTransaction', (params) => {
    const transaction = readBack(params.transaction);
    simulated.push(transaction);
    if (simulate !== undefined) return simulate();
    const { name, args } = invocationOf(transaction);
    const entries = signatureEntries === undefined ? [sourceAccountSignatureEntry(CONTRACT_ID, name, args)] : signatureEntries(name, args);
    return simulationSuccess(xdr.ScVal.scvVoid(), { authEntries: entries });
  });
  return simulated;
}

/** Each change, the contract's call it makes, and whether that call names the wallet. */
const CHANGES = [
  ['join', 'join', true],
  ['start', 'start', false],
  ['pay', 'pay', true],
  ['payOut', 'pay_out', false],
  ['closeRound', 'close_round', false],
  ['takeBack', 'take_back', true],
];

test('each change is exactly the contract’s call, prepared for the connected wallet to sign', async () => {
  // `pay_out` and `close_round` ask nobody to sign; the others ask the wallet that sends them.
  const asksNobody = new Set(['payOut', 'closeRound']);
  for (const [change, name, namesWallet] of CHANGES) {
    await withNetwork(async (network) => {
      const simulated = answerPrepare(network, { signatureEntries: asksNobody.has(change) ? () => [] : undefined });
      const prepared = await prepareCircleCall(CONTRACT_ID, ORGANIZER, change, ENDPOINTS);
      assert.equal(prepared.ok, true, `${change}: ${JSON.stringify(prepared)}`);
      assert.equal(simulated.length, 1);
      assert.equal(simulated[0].source, ORGANIZER);
      const prepare = readBack(prepared.xdr);
      assert.equal(prepare.source, ORGANIZER, 'the connected wallet sends the change and pays the small fee');
      assert.equal(prepare.signatures.length, 0, 'nothing is signed here');
      const call = invocationOf(prepare);
      assert.equal(call.contract, CONTRACT_ID);
      assert.equal(call.name, name);
      assert.deepEqual(xdrOf(call.args), xdrOf(namesWallet ? [scAddress(ORGANIZER)] : []), change);
    });
  }
});

test('a change that is not one of the six, or a wallet that is not one, is refused before the network is asked', async () => {
  await withNetwork(async (network) => {
    for (const unknown of ['circle', 'pay_out', 'withdraw', '', 'constructor', 'toString']) {
      assert.deepEqual(await prepareCircleCall(CONTRACT_ID, AYSE, unknown, ENDPOINTS), { ok: false, reason: 'no-such-call' }, unknown);
    }
    for (const wallet of [CONTRACT_ID, AYSE.toLowerCase(), '', `${AYSE.slice(0, -1)}A`]) {
      assert.deepEqual(await prepareCircleCall(CONTRACT_ID, wallet, 'pay', ENDPOINTS), { ok: false, reason: 'invalid-address' });
    }
    assert.deepEqual(await prepareCircleCall(AYSE, AYSE, 'pay', ENDPOINTS), { ok: false, reason: 'not-a-contract-address' });
    assert.equal(network.requests.length, 0);
  });
});

test('the contract’s refusals 903 to 915, and the test money’s own, come back with their number before anything is signed', async () => {
  // Each refusal, with a change that can meet it.
  const refusals = [
    [903, 'join'],
    [904, 'join'],
    [905, 'join'],
    [903, 'start'],
    [906, 'start'],
    [907, 'pay'],
    [908, 'pay'],
    [909, 'pay'],
    [910, 'pay'],
    // The test money's contract refuses a wallet that cannot spend the contribution with its own number.
    [10, 'pay'],
    [907, 'payOut'],
    [911, 'payOut'],
    [907, 'closeRound'],
    [912, 'closeRound'],
    [913, 'closeRound'],
    [908, 'takeBack'],
    [914, 'takeBack'],
    [915, 'takeBack'],
  ];
  for (const [code, change] of refusals) {
    await withNetwork(async (network) => {
      answerPrepare(network, { simulate: () => simulationError(`Error(Contract, #${code})`) });
      assert.deepEqual(await prepareCircleCall(CONTRACT_ID, ORGANIZER, change, ENDPOINTS), { ok: false, reason: 'call-refused', code }, `${change} ${code}`);
      const stepsSeen = [];
      assert.deepEqual(
        await doCircleCall(CONTRACT_ID, ORGANIZER, change, (step) => stepsSeen.push(step), ENDPOINTS),
        { ok: false, reason: 'call-refused', code, hash: null },
        `${change} ${code}`,
      );
      assert.deepEqual(stepsSeen, ['preparing'], 'the wallet was never asked to approve');
      assert.ok(!network.requests.some((request) => request.json.method === 'sendTransaction'), 'nothing was sent');
    });
  }
});

test('a change on a circle whose record needs restoring is contract-archived, before anything is signed', async () => {
  const restore = { restorePreamble: { minResourceFee: '1000', transactionData: sorobanData('1000').toXDR('base64') } };
  for (const [change] of CHANGES) {
    await withNetwork(async (network) => {
      answerPrepare(network, { simulate: () => ({ ...simulationSuccess(xdr.ScVal.scvVoid()), ...restore }) });
      assert.deepEqual(await prepareCircleCall(CONTRACT_ID, ORGANIZER, change, ENDPOINTS), { ok: false, reason: 'contract-archived' }, change);
    });
  }
});

/** An entry asking `address` itself to sign `name`, as the network gives one when another wallet must sign. */
function addressSignatureEntry(address, name, args) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: new xdr.Int64(7),
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: sourceAccountSignatureEntry(CONTRACT_ID, name, args).rootInvocation(),
  });
}

test('a start from a wallet that is not the organizer is needs-another-signature, and the wallet is never asked', async () => {
  // The contract asks the organizer to sign every start: from a member's wallet, that is another wallet's signature.
  const organizerMustSign = (name, args) => [addressSignatureEntry(ORGANIZER, name, args)];
  await withNetwork(async (network) => {
    answerPrepare(network, { wallet: FRIEND, signatureEntries: organizerMustSign });
    assert.deepEqual(await prepareCircleCall(CONTRACT_ID, AYSE, 'start', ENDPOINTS), { ok: false, reason: 'needs-another-signature' });
  });
  await withNetwork(async (network) => {
    answerPrepare(network, { wallet: FRIEND, signatureEntries: organizerMustSign });
    const stepsSeen = [];
    const change = await doCircleCall(CONTRACT_ID, AYSE, 'start', (step) => stepsSeen.push(step), ENDPOINTS);
    assert.deepEqual(change, { ok: false, reason: 'needs-another-signature', hash: null });
    assert.deepEqual(stepsSeen, ['preparing'], 'the wallet was never asked to approve');
    assert.deepEqual(network.requests.map((request) => request.json.method), ['getLedgerEntries', 'simulateTransaction']);
  });
});

test('a wallet the network has never seen cannot make a change, and is told so before anything is signed', async () => {
  await withNetwork(async (network) => {
    network.rpc('getLedgerEntries', () => noLedgerEntries());
    assert.deepEqual(await prepareCircleCall(CONTRACT_ID, AYSE, 'join', ENDPOINTS), { ok: false, reason: 'not-funded' });
  });
});

test('a prepared change waits for the wallet, and without one nothing is sent', async () => {
  // These checks run in Node, where no Varial can be: the wallet step answers that, and nothing goes out.
  for (const [change] of CHANGES) {
    await withNetwork(async (network) => {
      answerPrepare(network);
      const stepsSeen = [];
      assert.deepEqual(
        await doCircleCall(CONTRACT_ID, ORGANIZER, change, (step) => stepsSeen.push(step), ENDPOINTS),
        { ok: false, reason: 'wallet-missing', hash: null },
        change,
      );
      assert.deepEqual(stepsSeen, ['preparing', 'approving'], change);
      assert.ok(!network.requests.some((request) => request.json.method === 'sendTransaction'), `${change}: nothing was sent`);
    });
  }
  // The steps are optional to hear.
  await withNetwork(async (network) => {
    answerPrepare(network);
    assert.deepEqual(await doCircleCall(CONTRACT_ID, ORGANIZER, 'pay', undefined, ENDPOINTS), { ok: false, reason: 'wallet-missing', hash: null });
  });
});

/** A payment prepared against the stand-in and signed by the wallet, for the test network. */
async function signedPay() {
  const setup = installFakeNetwork();
  try {
    answerPrepare(setup);
    const prepared = await prepareCircleCall(CONTRACT_ID, ORGANIZER, 'pay', ENDPOINTS);
    assert.equal(prepared.ok, true);
    return { signedXdr: signAs(WALLET, prepared.xdr), hash: readBack(prepared.xdr).hash().toString('hex') };
  } finally {
    setup.restore();
  }
}

test('a signed change is sent once and confirmed, and keeps its reference only where it is or may be on the network', async () => {
  const { signedXdr, hash } = await signedPay();
  await withNetwork(async (network) => {
    network.rpc('sendTransaction', (params) => {
      assert.equal(params.transaction, signedXdr);
      return sendAnswer('PENDING', hash);
    });
    const answers = ['NOT_FOUND', 'SUCCESS'];
    network.rpc('getTransaction', () => transactionAnswer(answers.shift(), hash));
    assert.deepEqual(await sendSignedCircleCall(signedXdr, ENDPOINTS), { ok: true, hash });
    assert.equal(network.requests.filter((request) => request.json.method === 'sendTransaction').length, 1);
  });
  await withNetwork(async (network) => {
    // Refused on the network with the contract's number (another member's change came first): on the explorer too.
    network.rpc('sendTransaction', () => sendAnswer('PENDING', hash));
    network.rpc('getTransaction', () =>
      transactionAnswer('FAILED', hash, { diagnosticEventsXdr: [diagnosticContractError(909).toXDR('base64')] }),
    );
    assert.deepEqual(await sendSignedCircleCall(signedXdr, ENDPOINTS), { ok: false, reason: 'call-refused', code: 909, hash });
  });
  await withNetwork(async (network) => {
    // Never confirmed within the wait: it may still go through, so it keeps its reference.
    network.rpc('sendTransaction', () => sendAnswer('PENDING', hash));
    network.rpc('getTransaction', () => transactionAnswer('NOT_FOUND', hash));
    assert.deepEqual(await sendSignedCircleCall(signedXdr, ENDPOINTS), { ok: false, reason: 'still-pending', hash });
  });
  await withNetwork(async (network) => {
    // The network did not take it: nothing to see on the explorer.
    network.rpc('sendTransaction', () => sendAnswer('TRY_AGAIN_LATER', hash));
    assert.deepEqual(await sendSignedCircleCall(signedXdr, ENDPOINTS), { ok: false, reason: 'busy', hash: null });
  });
  await withNetwork(async (network) => {
    assert.deepEqual(await sendSignedCircleCall('', ENDPOINTS), { ok: false, reason: 'not-a-transaction', hash: null });
    assert.equal(network.requests.length, 0);
  });
});
