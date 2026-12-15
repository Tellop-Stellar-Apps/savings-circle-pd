/**
 * The savings circle's screens drawn by React itself, on the server, from the
 * real components and the real locale files, in English and in Turkish.
 *
 * Held here: the first page opens with what the app is and what it shows about
 * Stellar, beside the working part under a heading of its own, then how it
 * works; the ring draws one seat for each place, from the same reading as the
 * list; before publishing it shows a marked example and what goes into each of
 * the five values, named as Tellop's Stellar page names them, with the kit's
 * own address of test XLM to copy; a published circle's first paint asks
 * the network for nothing; every wallet state reads in words (Tellop's
 * preview, no wallet, not connected, another network, no test XLM); a cleared
 * test network, a circle with other money and a circle that cannot be read
 * are ordinary states; each stage of the circle shows the members in order,
 * who has paid and whose turn it is; the connected wallet gets exactly the
 * buttons it may use; a step underway rests every other button; and a
 * refusal reads in its own words. Every control is a kit piece, no bare
 * message key reaches the page, and nothing is written to the console or
 * asked of the network while any of it draws.
 *
 * The `.tsx` and `.jsx` files are turned into plain JavaScript here with
 * Next's own compiler, as `tests/chart.test.mjs` does.
 *
 * The page takes the project's language (`getLocale()`). It draws here in a
 * language this file sets, English and then Turkish, never the one in
 * `lib/i18n/language.json`: Tellop writes "tr" there for a person who reads
 * Turkish, and `tests/i18n.test.mjs` rewrites that file for a moment while the
 * other test files run beside it. The page also reads the contract's record
 * from the folder the app runs in, so this file moves into an empty temporary
 * folder first: a record on the computer that runs the tests changes nothing
 * here, and the published page is drawn from a record written there.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CONTRACT_ID, captureConsole, installFakeNetwork, testAccount } from './fixtures/stellar/fake-network.mjs';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const swc = require('next/dist/build/swc/index.js');
await swc.loadBindings();

/** The project's language as `lib/i18n/index.js` reads it, in this file only: `inLanguage` sets it; English otherwise. */
const SET_LANGUAGE = `data:text/javascript,${encodeURIComponent(
  `export { readWords } from ${JSON.stringify(new URL('../lib/i18n/language.node.js', import.meta.url).href)};
   export function readLanguage() { return JSON.stringify({ language: globalThis.savingsCircleTestLanguage ?? 'en' }); }`,
)}`;

/** Runs `work` with the project's language set to `locale`. */
async function inLanguage(locale, work) {
  globalThis.savingsCircleTestLanguage = locale;
  try {
    return await work();
  } finally {
    delete globalThis.savingsCircleTestLanguage;
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '#project-language') return { url: SET_LANGUAGE, shortCircuit: true };
    // `@/` is the app's own folder; the kit's pieces are `.jsx`, its plain modules `.js`.
    if (specifier.startsWith('@/')) {
      for (const ending of ['.jsx', '.js', '/index.js']) {
        const candidate = new URL(`${specifier.slice(2)}${ending}`, root);
        if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const typed = url.endsWith('.tsx');
    if (!typed && !url.endsWith('.jsx')) return nextLoad(url, context);
    const { code } = swc.transformSync(readFileSync(fileURLToPath(url), 'utf8'), {
      filename: fileURLToPath(url),
      jsc: {
        parser: typed ? { syntax: 'typescript', tsx: true } : { syntax: 'ecmascript', jsx: true },
        transform: { react: { runtime: 'automatic' } },
        target: 'es2022',
      },
      module: { type: 'es6' },
    });
    return { format: 'module', source: code, shortCircuit: true };
  },
});

const { createElement } = await import('react');
const { renderToString } = await import('react-dom/server');
const { default: Page } = await import('../app/page.tsx');
const { CircleArea } = await import('../app/circle-area.tsx');
const { CircleScreen } = await import('../app/circle-screen.tsx');
const { EXAMPLE_CIRCLE } = await import('../app/circle-example.ts');
const { momentWords, refusalWords, shortAddress, testMoneyWords, timeLeftWords } = await import('../app/circle-words.ts');
const { problemWords } = await import('../app/stellar-problems.ts');
const { MESSAGES, getLocale, t } = await import('../lib/i18n/index.js');
const { circleFromAnswer } = await import('../lib/stellar/circle.ts');
const { TEST_MONEY_CONTRACT } = await import('../lib/stellar/deployment.ts');

const LANGUAGES = ['en', 'tr'];

/* The page reads the contract's record from the folder it runs in: an empty temporary one, from here on. */
const home = process.cwd();
const emptyFolder = mkdtempSync(path.join(tmpdir(), 'savings-circle-screens-'));
const publishedFolder = mkdtempSync(path.join(tmpdir(), 'savings-circle-published-'));
mkdirSync(path.join(publishedFolder, 'stellar', 'contracts'), { recursive: true });
writeFileSync(
  path.join(publishedFolder, 'stellar', 'contracts', 'circle.json'),
  JSON.stringify({ contractId: CONTRACT_ID, publishedAt: '2026-01-05T09:00:00Z', wasmSha256: 'ab'.repeat(32), checked: true }),
);
process.chdir(emptyFolder);
after(() => {
  process.chdir(home);
  rmSync(emptyFolder, { recursive: true, force: true });
  rmSync(publishedFolder, { recursive: true, force: true });
});

/** Draws `element` with the network and the console watched: neither may be touched. */
function draw(element) {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    return renderToString(element);
  } finally {
    quiet.restore();
    network.restore();
    assert.deepEqual(quiet.seen, [], 'something was written to the console');
    assert.deepEqual(network.requests, [], 'the network was asked something');
  }
}

/** HTML text with its tags and entities taken out, for looking for words. */
function text(html) {
  return html.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
}

/** Whether `html` shows `words`, read as a person reads them. */
function shows(html, words) {
  return text(html).includes(text(words));
}

/** Message keys that reached the page as they are, because no word was found for them. */
function bareKeys(html) {
  return Object.keys(MESSAGES.en).filter((key) => text(html).includes(key));
}

/** Every button on the page: its words, and whether it rests. Each must be the kit's (it carries `data-slot`). */
function buttons(html) {
  return [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)].map(([, attributes, inside]) => {
    assert.match(attributes, /data-slot=/, 'a plain button was drawn where the kit has the piece');
    return { words: text(inside).trim(), rests: /\sdisabled(?:=""|\s|$)/.test(attributes) };
  });
}

const buttonWords = (html) => buttons(html).map((button) => button.words);

/** What every drawn screen must hold to, whatever it shows. */
function assertClean(html, label) {
  assert.deepEqual(bareKeys(html), [], `${label}: a bare message key reached the page`);
  assert.ok(!/<(?:input|select|textarea)\b/.test(html), `${label}: a plain field was drawn`);
  buttons(html);
}

/* ------------------------------------------------------------------------ */
/* What the screens are handed                                              */
/* ------------------------------------------------------------------------ */

const [ADA, BORA, CAN, OUTSIDER] = [11, 12, 13, 15].map((fill) => testAccount(fill).publicKey());
const XLM = BigInt(10_000_000);
const START = 1_800_000_000;
const DAY = 86_400;

function circle({ stage = 'Running', round = 1, wallets = [ADA, BORA, CAN], count = wallets.length, paid = [], back = [], now = START, ends = START + DAY } = {}) {
  const joining = stage === 'Joining';
  const read = circleFromAnswer({
    organizer: ADA,
    money_contract: TEST_MONEY_CONTRACT,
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
const nothing = () => {};

/** What the wallet card is handed: at rest, looking for the wallet, unless told otherwise. */
function hold(more = {}) {
  return {
    wallet: { kind: 'checking' },
    balance: { kind: 'reading' },
    busy: false,
    setBusy: nothing,
    connectWait: null,
    fundingWait: null,
    fundingProblem: null,
    fundingOutcome: null,
    connect: nothing,
    getTestMoney: nothing,
    readBalance: nothing,
    ...more,
  };
}

/** A connected wallet on the test network that holds test XLM. */
const connected = (address, more = {}) => hold({ wallet: { kind: 'connected', address }, balance: { kind: 'funded', testMoney: '10000.0000000' }, ...more });

/** The working part, drawn for `state` and `walletHold`. */
function screen(locale, state, walletHold = hold(), more = {}) {
  const html = draw(
    createElement(CircleScreen, {
      locale,
      state,
      hold: walletHold,
      testMoneyContract: TEST_MONEY_CONTRACT,
      running: null,
      stepWait: null,
      outcome: null,
      readingNow: false,
      onReadAgain: nothing,
      onStep: nothing,
      ...more,
    }),
  );
  assertClean(html, `${locale} ${state.kind}`);
  return html;
}

const TEN = (locale) => testMoneyWords(BigInt(10) * XLM, locale);
const THIRTY = (locale) => testMoneyWords(BigInt(30) * XLM, locale);

/* ------------------------------------------------------------------------ */
/* The first page                                                           */
/* ------------------------------------------------------------------------ */

test('the language this file sets is the one the page reads, whatever language.json holds', async () => {
  assert.equal(getLocale(), 'en');
  assert.equal(await inLanguage('tr', () => getLocale()), 'tr');
  assert.equal(getLocale(), 'en');
});

for (const locale of LANGUAGES) {
  test(`${locale}: the first page opens with what the app is and what it shows about Stellar, then an example, then how it works`, async () => {
    const html = await inLanguage(locale, async () => draw(await Page()));
    assertClean(html, `${locale} first page`);
    assert.match(html, /^<main\b[^>]*data-tellop-app-marker="ok"/, 'the marker is not on the outermost element');
    assert.match(html, new RegExp(`<h1[^>]*>${t('app.title', locale)}</h1>`));
    // The opening, in order: what it is, what it shows about Stellar, test money only; then the working part; then what to fill in; then the steps and the limits.
    const order = ['app.tagline', 'circle.opening.stellar', 'stellar.testMoneyApp', 'circle.work.title', 'circle.example.title', 'wallet.title', 'circle.guide.title', 'circle.how.title', 'circle.how.publishTitle', 'circle.how.publish', 'circle.how.joinTitle', 'circle.how.join', 'circle.how.payTitle', 'circle.how.pay', 'circle.how.potTitle', 'circle.how.pot', 'circle.how.lateTitle', 'circle.how.late', 'circle.trust.title', 'circle.trust.earlyTitle', 'circle.trust.early', 'circle.trust.openTitle', 'circle.trust.open'];
    const read = text(html);
    const places = order.map((key) => read.indexOf(text(t(key, locale))));
    assert.ok(places.every((at) => at >= 0), `${locale}: a part of the first page is missing: ${order.filter((_, at) => places[at] < 0)}`);
    assert.deepEqual([...places].sort((a, b) => a - b), places, 'the parts of the first page are out of order');
    assert.ok(shows(html, t('stellar.testNetwork', locale)));
    // Every heading, in order: the name; the working part and what is under it; what to fill in; how it works with its steps; the limits.
    const headings = [...html.matchAll(/<(h[1-6])\b[^>]*>(.*?)<\/\1>/gs)].map(([, level, inside]) => `${level} ${text(inside).trim()}`);
    assert.deepEqual(headings, [
      `h1 ${t('app.title', locale)}`,
      `h2 ${t('circle.work.title', locale)}`,
      `h3 ${t('circle.example.title', locale)} ${t('circle.example.badge', locale)}`,
      `h3 ${t('circle.stage.round', locale, { round: '2', count: '4' })}`,
      `h3 ${t('circle.members.title', locale)}`,
      `h2 ${t('circle.guide.title', locale)}`,
      `h2 ${t('circle.how.title', locale)}`,
      ...['circle.how.publishTitle', 'circle.how.joinTitle', 'circle.how.payTitle', 'circle.how.potTitle', 'circle.how.lateTitle'].map((key) => `h3 ${t(key, locale)}`),
      `h2 ${t('circle.trust.title', locale)}`,
      `h3 ${t('circle.trust.earlyTitle', locale)}`,
      `h3 ${t('circle.trust.openTitle', locale)}`,
    ]);
    // The working part's own heading is not drawn; it stands after the opening and before the circle.
    const workTitle = html.indexOf('<h2 class="sr-only" id="circle-work-title">');
    assert.ok(html.indexOf('</header>') >= 0 && html.indexOf('</header>') < workTitle && workTitle < html.indexOf('class="circle-cloth"'), 'the working part’s heading is not between the opening and the circle');
    // Not published: the example, marked as one, and no circle of the person's own.
    assert.ok(shows(html, t('circle.example.badge', locale)));
    assert.ok(shows(html, t('circle.example.note', locale)));
    assert.ok(!shows(html, t('circle.reading', locale)));
    // The wallet is only looked for at first paint: no button to connect yet, and none of the circle's steps.
    assert.ok(shows(html, t('wallet.checking', locale)));
    assert.deepEqual(buttonWords(html), [t('circle.copy', locale)]);
    assert.ok(!html.includes('stellar.expert'), 'a link to Stellar Expert was drawn on a first paint');
  });

  test(`${locale}: the first page of a published circle reads it in the browser, and asks nothing while it draws`, async () => {
    process.chdir(publishedFolder);
    try {
      const html = await inLanguage(locale, async () => draw(await Page()));
      assertClean(html, `${locale} published first page`);
      assert.ok(shows(html, t('circle.reading', locale)));
      assert.ok(shows(html, t('circle.how.title', locale)));
      assert.ok(!shows(html, t('circle.example.badge', locale)), 'the example was drawn for a published circle');
      assert.ok(!shows(html, t('circle.guide.title', locale)));
      assert.deepEqual(buttonWords(html), []);
    } finally {
      process.chdir(emptyFolder);
    }
  });
}

test('the working part’s first paint follows the address it is handed, in both languages', () => {
  for (const locale of LANGUAGES) {
    const before = draw(createElement(CircleArea, { locale, contractId: null, testMoneyContract: TEST_MONEY_CONTRACT }));
    assert.ok(shows(before, t('circle.example.note', locale)));
    const after = draw(createElement(CircleArea, { locale, contractId: CONTRACT_ID, testMoneyContract: TEST_MONEY_CONTRACT }));
    assert.ok(shows(after, t('circle.reading', locale)));
    assert.ok(!shows(after, t('circle.example.note', locale)));
  }
});

/* ------------------------------------------------------------------------ */
/* Not published: the example and what to fill in                           */
/* ------------------------------------------------------------------------ */

test('before publishing, the page shows the example circle and what goes into each of the five values', () => {
  for (const locale of LANGUAGES) {
    const html = screen(locale, { kind: 'not-published' });
    // The example: its pot, its round, whose turn it is, who has paid, and the time left with no day.
    assert.ok(shows(html, testMoneyWords(BigInt(40) * XLM, locale)));
    assert.ok(shows(html, t('circle.stage.round', locale, { round: '2', count: '4' })));
    assert.ok(shows(html, t('circle.turn', locale, { member: shortAddress(EXAMPLE_CIRCLE.members[1].wallet) })));
    assert.ok(shows(html, t('circle.paidCount', locale, { paid: '2', count: '4' })));
    assert.ok(shows(html, timeLeftWords({ kind: 'days', count: 3 }, locale)));
    assert.ok(!shows(html, t('circle.deadline', locale, momentWords(EXAMPLE_CIRCLE.roundEnds, locale))), 'the example shows a day of its own');
    for (const member of EXAMPLE_CIRCLE.members) assert.ok(shows(html, shortAddress(member.wallet)));
    // The guide: each value under the name Tellop's Stellar page gives it (the same in every language), in order, and what goes into it.
    const guide = /<dl class="circle-values">(.*?)<\/dl>/s.exec(html)?.[1] ?? '';
    assert.deepEqual([...guide.matchAll(/<dt>([^<]*)<\/dt>/g)].map(([, name]) => name), ['Organizer', 'Money contract', 'Contribution', 'Member count', 'Round days'], locale);
    assert.ok(!/money_contract|member_count|round_days/.test(html), `${locale}: a value is named as the code writes it`);
    assert.ok(shows(html, t('circle.guide.intro', locale)));
    assert.ok(shows(html, t('circle.guide.organizer', locale)));
    // With no wallet connected, the guide says where the person finds their own address.
    assert.ok(shows(html, t('circle.guide.organizerFind', locale)));
    assert.ok(!shows(html, t('circle.guide.organizerConnected', locale)));
    assert.ok(shows(html, t('circle.guide.contribution', locale, { least: '1', most: '500' })));
    assert.ok(shows(html, t('circle.guide.memberCount', locale, { least: '2', most: '12' })));
    assert.ok(shows(html, t('circle.guide.roundDays', locale, { least: '1', most: '7' })));
    // The address of test XLM is the kit's own, whole, for copying.
    assert.ok(html.includes(`>${TEST_MONEY_CONTRACT}<`));
    assert.deepEqual(buttonWords(html), [t('circle.copy', locale)]);
  }
});

test('with a wallet connected before publishing, "Money contract" still gives the address of test XLM, and "Organizer" the wallet’s own', () => {
  for (const locale of LANGUAGES) {
    const html = screen(locale, { kind: 'not-published' }, connected(ADA));
    // Each value's tile: its name, and everything under it.
    const tile = Object.fromEntries([...html.matchAll(/<div class="circle-value"[^>]*><dt>([^<]*)<\/dt><dd>(.*?)<\/dd><\/div>/gs)].map(([, name, inside]) => [name, inside]));
    assert.ok(tile['Money contract'].includes(`>${TEST_MONEY_CONTRACT}<`), `${locale}: the address of test XLM is not under "Money contract"`);
    assert.ok(!tile['Money contract'].includes(ADA), `${locale}: the wallet’s address stands under "Money contract"`);
    assert.ok(tile.Organizer.includes(`>${ADA}<`), `${locale}: the connected wallet’s address is not under "Organizer"`);
    assert.ok(!tile.Organizer.includes(TEST_MONEY_CONTRACT), `${locale}: the address of test XLM stands under "Organizer"`);
    assert.ok(shows(tile.Organizer, t('circle.guide.organizerConnected', locale)));
  }
});

/** The card with the rules and the members, as drawn: from its own opening tag to where the working part ends. */
function detailsCard(html) {
  const from = html.search(/<div[^>]*class="[^"]*\bcircle-details\b/);
  assert.notEqual(from, -1, 'the card with the rules and the members is not drawn');
  const to = html.indexOf('id="circle-guide-title"', from);
  return html.slice(from, to === -1 ? undefined : to);
}

test('the made-up members stand on a card that says "Example" itself, and a real circle’s card never says it', () => {
  const mark = /<span[^>]*class="[^"]*\bcircle-example-mark\b[^"]*"[^>]*>([^<]*)<\/span>/;
  for (const locale of LANGUAGES) {
    // Before publishing: the made-up organizer and members are on this card, and the card carries the mark.
    const example = detailsCard(screen(locale, { kind: 'not-published' }));
    for (const member of EXAMPLE_CIRCLE.members) assert.ok(shows(example, shortAddress(member.wallet)), locale);
    assert.equal(mark.exec(example)?.[1], t('circle.example.badge', locale), `${locale}: the example’s members are not marked as an example`);
    // The mark is the card's first line: the made-up organizer and every made-up member come after it.
    assert.ok(example.search(mark) < example.indexOf(shortAddress(EXAMPLE_CIRCLE.organizer)), `${locale}: a made-up wallet stands before the mark`);
    // The same holds with a wallet connected before publishing.
    assert.equal(mark.exec(detailsCard(screen(locale, { kind: 'not-published' }, connected(ADA))))?.[1], t('circle.example.badge', locale));
    // A published circle: real members, and no such mark anywhere on the working part.
    const real = screen(locale, shown(circle({ paid: [ADA] })), connected(BORA));
    assert.ok(shows(detailsCard(real), shortAddress(ADA)));
    assert.ok(!mark.test(real), `${locale}: a real circle is marked as an example`);
    assert.ok(!shows(real, t('circle.example.note', locale)));
  }
});

test('the values file names the kit’s own address of test XLM and leaves the organizer to the person', () => {
  const values = JSON.parse(readFileSync(new URL('../stellar/contracts/circle.values.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(values), ['organizer', 'money_contract', 'contribution', 'member_count', 'round_days']);
  assert.equal(values.organizer, '');
  assert.equal(values.money_contract, TEST_MONEY_CONTRACT);
  // No value is a day or a time: a round starts with a call.
  for (const [name, value] of Object.entries(values)) assert.ok(!/\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/.test(value), name);
});

/* ------------------------------------------------------------------------ */
/* The wallet's states                                                      */
/* ------------------------------------------------------------------------ */

test('inside Tellop’s preview the wallet card shows the one-line hint, and no button to connect', () => {
  for (const locale of LANGUAGES) {
    const html = screen(locale, shown(circle()), hold({ wallet: { kind: 'preview' } }));
    assert.ok(shows(html, problemWords('open-in-browser', locale)));
    assert.deepEqual(buttonWords(html), [t('circle.readAgain', locale)]);
    assert.ok(!shows(html, t('circle.you.title', locale)));
  }
});

test('with no wallet in the browser, the card says so and its connect button rests', () => {
  for (const locale of LANGUAGES) {
    const html = screen(locale, shown(circle()), hold({ wallet: { kind: 'missing' } }));
    assert.ok(shows(html, problemWords('wallet-missing', locale)));
    assert.ok(shows(html, t('wallet.getFreighter', locale)));
    assert.deepEqual(buttons(html).filter((button) => button.words === t('wallet.connect', locale)), [{ words: t('wallet.connect', locale), rests: true }]);
  }
});

test('a wallet that is not connected gets Connect, a problem in words, and none of the circle’s steps', () => {
  for (const locale of LANGUAGES) {
    const ready = screen(locale, shown(circle()), hold({ wallet: { kind: 'ready', problem: null } }));
    assert.deepEqual(buttons(ready), [
      { words: t('circle.readAgain', locale), rests: false },
      { words: t('wallet.connect', locale), rests: false },
    ]);
    assert.ok(shows(ready, t('circle.wallet.intro', locale)));
    const declined = screen(locale, shown(circle()), hold({ wallet: { kind: 'ready', problem: 'declined' } }));
    assert.ok(shows(declined, problemWords('declined', locale)));
    // Waiting for Varial: the button says so, rests, and says that Varial is opening.
    const connecting = screen(locale, shown(circle()), hold({ wallet: { kind: 'connecting' }, busy: true, connectWait: { stage: 'connecting', slow: false } }));
    assert.ok(buttons(connecting).some((button) => button.words === t('wallet.connecting', locale) && button.rests));
    assert.ok(shows(connecting, t('wallet.freighterOpening', locale)));
  }
});

test('a wallet on another network is asked to switch to the test network, and gets none of the circle’s steps', () => {
  for (const locale of LANGUAGES) {
    const html = screen(locale, shown(circle()), hold({ wallet: { kind: 'wrong-network', address: BORA, busy: false } }));
    assert.ok(shows(html, t('wallet.wrongNetwork', locale)));
    assert.ok(shows(html, shortAddress(BORA)));
    assert.deepEqual(buttonWords(html), [t('circle.readAgain', locale), t('wallet.checkAgain', locale)]);
    assert.ok(!shows(html, t('circle.action.pay', locale, { amount: TEN(locale) })));
  }
});

test('a connected wallet with no test XLM gets the kit’s way to get some, and none of the circle’s steps', () => {
  for (const locale of LANGUAGES) {
    const html = screen(locale, shown(circle()), hold({ wallet: { kind: 'connected', address: BORA }, balance: { kind: 'not-funded' } }));
    assert.ok(shows(html, problemWords('not-funded', locale)));
    assert.ok(shows(html, t('stellar.testMoney', locale, { amount: '0' })));
    assert.deepEqual(buttonWords(html), [t('circle.readAgain', locale), t('wallet.getTestMoney', locale), t('wallet.useAnother', locale)]);
    assert.ok(!shows(html, t('circle.you.title', locale)));
    // Its balance still being read, or not read at all: no step either.
    const reading = screen(locale, shown(circle()), hold({ wallet: { kind: 'connected', address: BORA }, balance: { kind: 'reading' } }));
    assert.ok(shows(reading, t('wallet.balanceReading', locale)));
    assert.ok(!shows(reading, t('circle.you.title', locale)));
    const unread = screen(locale, shown(circle()), hold({ wallet: { kind: 'connected', address: BORA }, balance: { kind: 'problem', reason: 'unreachable' } }));
    assert.ok(shows(unread, problemWords('unreachable', locale)));
    assert.deepEqual(buttonWords(unread), [t('circle.readAgain', locale), t('wallet.tryAgain', locale), t('wallet.useAnother', locale)]);
  }
});

test('a connected wallet reads its address and its test XLM, and can change to another wallet', () => {
  for (const locale of LANGUAGES) {
    const html = screen(locale, shown(circle({ paid: [BORA] })), connected(BORA));
    assert.ok(html.includes(`title="${BORA}"`));
    assert.ok(shows(html, t('stellar.testMoney', locale, { amount: locale === 'tr' ? '10.000' : '10,000' })));
    assert.ok(shows(html, t('wallet.useAnotherHint', locale)));
    assert.ok(buttonWords(html).includes(t('wallet.useAnother', locale)));
  }
});

test('a connected wallet’s card opens with its own part of the circle, and no longer asks for a connection', () => {
  for (const locale of LANGUAGES) {
    const card = (html) => /<div[^>]*data-stellar-wallet-panel="".*?<\/section>.*?<\/dl>/s.exec(html)?.[0] ?? '';
    const html = screen(locale, shown(circle({ round: 2, paid: [ADA] })), connected(CAN));
    // The order in the card: what this wallet may do now, its button, then the wallet and what it holds.
    const order = [t('wallet.title', locale), t('circle.you.title', locale), t('circle.action.pay', locale, { amount: TEN(locale) }), t('wallet.address', locale)].map((words) => text(card(html)).indexOf(text(words)));
    assert.ok(order.every((at, index) => at !== -1 && (index === 0 || at > order[index - 1])), `${locale}: the wallet card’s order is ${order.join(', ')}`);
    // The sentence that asks for a connection is for a wallet that is not connected yet, on the test network or on another.
    assert.ok(!shows(html, t('circle.wallet.intro', locale)), `${locale}: a connected wallet is still asked to connect`);
    for (const wallet of [{ kind: 'checking' }, { kind: 'preview' }, { kind: 'missing' }, { kind: 'ready', problem: null }, { kind: 'connecting' }, { kind: 'wrong-network', address: BORA, busy: false }]) {
      assert.ok(shows(screen(locale, shown(circle()), hold({ wallet })), t('circle.wallet.intro', locale)), `${locale} ${wallet.kind}`);
    }
    // A member who cannot pay reads why in a note of its own, where the button would be.
    const short = screen(locale, shown(circle({ round: 2, paid: [ADA] })), connected(CAN, { balance: { kind: 'funded', testMoney: '9.9999999' } }));
    const note = /<div class="circle-note" data-tone="plain">(.*?)<\/div><\/div>/s.exec(short)?.[1] ?? '';
    assert.ok(shows(note, t('circle.you.tooLittle', locale, { amount: TEN(locale) })), `${locale}: the reason for no Pay button is not in a note`);
  }
});

test('a wallet stays connected, with its part of the circle, while and after a try to change to another one', () => {
  for (const locale of LANGUAGES) {
    const state = shown(circle({ paid: [ADA] }));
    // While Varial is asked: the button says so, every button rests, and the connected wallet's part stays on screen.
    const asking = screen(locale, state, connected(BORA, { busy: true, connectWait: { stage: 'connecting', slow: false } }));
    assert.ok(buttons(asking).every((button) => button.rests));
    assert.ok(buttonWords(asking).includes(t('wallet.connecting', locale)));
    assert.ok(shows(asking, t('circle.you.title', locale)));
    // The person said no in Varial: nothing happened, so the wallet is still connected and may still pay.
    const declined = screen(locale, state, hold({ wallet: { kind: 'connected', address: BORA, problem: 'declined' }, balance: { kind: 'funded', testMoney: '10000.0000000' } }));
    assert.ok(shows(declined, problemWords('declined', locale)));
    assert.ok(declined.includes(`title="${BORA}"`));
    assert.deepEqual(stepButtons(declined, locale), [t('circle.action.pay', locale, { amount: TEN(locale) })]);
    assert.ok(buttonWords(declined).includes(t('wallet.useAnother', locale)));
    // With no such try, no problem is drawn.
    assert.ok(!shows(screen(locale, state, connected(BORA)), problemWords('declined', locale)));
  }
});

/* ------------------------------------------------------------------------ */
/* A circle that cannot be shown                                            */
/* ------------------------------------------------------------------------ */

test('a cleared test network, other money and a circle that cannot be read are ordinary states in words', () => {
  for (const locale of LANGUAGES) {
    const reading = screen(locale, { kind: 'reading' }, connected(ADA));
    assert.ok(shows(reading, t('circle.reading', locale)));
    assert.deepEqual(buttonWords(reading), [t('wallet.useAnother', locale)]);

    const gone = screen(locale, { kind: 'gone' }, connected(ADA));
    assert.ok(shows(gone, t('circle.gone', locale)));
    assert.ok(shows(gone, t('circle.you.gone', locale)));
    assert.ok(!shows(gone, t('circle.you.unreadable', locale)), 'a cleared test network reads as something that waiting could mend');
    assert.deepEqual(buttonWords(gone), [t('circle.readAgain', locale), t('wallet.useAnother', locale)]);

    const other = screen(locale, { kind: 'other-money' }, connected(ADA));
    assert.ok(shows(other, t('circle.otherMoney', locale)));
    assert.ok(shows(other, 'Money contract'), 'the value to change is not named as Tellop names it');
    assert.ok(shows(other, t('circle.you.otherMoney', locale)));
    assert.ok(other.includes(`>${TEST_MONEY_CONTRACT}<`));
    assert.ok(!shows(other, t('circle.fact.pot', locale)) && !shows(other, THIRTY(locale)), 'an amount was shown for money that is not test XLM');
    assert.deepEqual(buttonWords(other), [t('circle.copy', locale), t('wallet.useAnother', locale)]);

    for (const reason of ['unreachable', 'busy', 'contract-archived', 'unexpected-answer', 'no-such-call']) {
      const problem = screen(locale, { kind: 'problem', problem: { ok: false, reason } }, connected(ADA));
      assert.ok(shows(problem, problemWords(reason, locale)), `${locale} ${reason}`);
      assert.ok(shows(problem, t('circle.you.unreadable', locale)));
      assert.deepEqual(buttonWords(problem), [t('circle.readAgain', locale), t('wallet.useAnother', locale)]);
    }

    // Not published, with a wallet connected: the guide offers that wallet's own address, whole, for the organizer's value.
    const unpublished = screen(locale, { kind: 'not-published' }, connected(ADA));
    assert.ok(shows(unpublished, t('circle.you.notPublished', locale)));
    assert.ok(shows(unpublished, t('circle.guide.organizerConnected', locale)));
    assert.ok(!shows(unpublished, t('circle.guide.organizerFind', locale)));
    assert.ok(unpublished.includes(`>${ADA}<`), 'the connected wallet’s whole address is not there to copy');
    assert.deepEqual(buttonWords(unpublished), [t('wallet.useAnother', locale), t('circle.copy', locale), t('circle.copy', locale)]);
  }
});

/* ------------------------------------------------------------------------ */
/* A circle, stage by stage                                                 */
/* ------------------------------------------------------------------------ */

/** The circle's own buttons on a screen: every button but "Read again" and the wallet card's own. */
function stepButtons(html, locale) {
  const others = [t('circle.readAgain', locale), t('wallet.useAnother', locale), t('circle.copy', locale)];
  return buttonWords(html).filter((words) => !others.includes(words));
}

test('while members join, the page shows the places in order, and only a wallet with no place may join', () => {
  for (const locale of LANGUAGES) {
    const open = shown(circle({ stage: 'Joining', wallets: [ADA, BORA], count: 3 }));
    const outsider = screen(locale, open, connected(OUTSIDER));
    assert.ok(shows(outsider, t('circle.stage.joining', locale, { taken: '2', count: '3' })));
    assert.ok(shows(outsider, THIRTY(locale)), 'the pot of a round');
    assert.ok(shows(outsider, t('circle.member.freePlace', locale)));
    assert.ok(text(outsider).indexOf(shortAddress(ADA)) < text(outsider).lastIndexOf(shortAddress(BORA)), 'the members are out of order');
    assert.ok(shows(outsider, t('circle.you.canJoin', locale, { place: '3' })));
    assert.deepEqual(stepButtons(outsider, locale), [t('circle.action.join', locale)]);

    const member = screen(locale, open, connected(BORA));
    assert.ok(shows(member, t('circle.you.joined', locale, { place: '2' })));
    assert.ok(shows(member, t('circle.member.you', locale)));
    assert.deepEqual(stepButtons(member, locale), []);

    const organizer = screen(locale, open, connected(ADA));
    assert.ok(shows(organizer, t('circle.you.startLater', locale)));
    assert.ok(shows(organizer, t('circle.fact.you', locale, { member: shortAddress(ADA) })));
    assert.deepEqual(stepButtons(organizer, locale), [], 'the organizer was offered Start while a place is free');
  }
});

test('once every place is taken, only the organizer gets Start', () => {
  for (const locale of LANGUAGES) {
    const full = shown(circle({ stage: 'Joining' }));
    const organizer = screen(locale, full, connected(ADA));
    assert.ok(shows(organizer, t('circle.stage.full', locale)));
    assert.ok(shows(organizer, t('circle.you.canStart', locale)));
    assert.deepEqual(stepButtons(organizer, locale), [t('circle.action.start', locale)]);
    const member = screen(locale, full, connected(BORA));
    assert.ok(shows(member, t('circle.you.waitStart', locale)));
    assert.deepEqual(stepButtons(member, locale), []);
    const outsider = screen(locale, full, connected(OUTSIDER));
    assert.ok(shows(outsider, t('circle.you.fullNoPlace', locale)));
    assert.deepEqual(stepButtons(outsider, locale), []);
  }
});

test('a running round shows the round, whose turn it is, who has paid and until when, and a member who has not paid gets Pay', () => {
  for (const locale of LANGUAGES) {
    const round = circle({ round: 2, paid: [ADA], now: START, ends: START + 5 * 3_600 });
    const html = screen(locale, shown(round), connected(CAN));
    assert.ok(shows(html, t('circle.stage.round', locale, { round: '2', count: '3' })));
    assert.ok(shows(html, t('circle.turn', locale, { member: shortAddress(BORA) })));
    assert.ok(shows(html, t('circle.paidCount', locale, { paid: '1', count: '3' })));
    assert.ok(shows(html, t('circle.deadline', locale, momentWords(START + 5 * 3_600, locale))));
    assert.ok(shows(html, timeLeftWords({ kind: 'hours', count: 5 }, locale)));
    assert.ok(shows(html, t('circle.asOf', locale, momentWords(START, locale))));
    for (const mark of ['circle.mark.gotPot', 'circle.mark.turn', 'circle.mark.paid', 'circle.mark.notPaid']) assert.ok(shows(html, t(mark, locale)), mark);
    assert.ok(shows(html, t('circle.you.pay', locale, { round: '2', amount: TEN(locale) })));
    assert.deepEqual(stepButtons(html, locale), [t('circle.action.pay', locale, { amount: TEN(locale) })]);
    assert.ok(!shows(html, t('circle.stage.again', locale)), 'a running circle talks of publishing another');

    // A member whose wallet holds one unit less than the contribution gets no Pay, and reads why; exactly the contribution is enough.
    const short = screen(locale, shown(round), connected(CAN, { balance: { kind: 'funded', testMoney: '9.9999999' } }));
    assert.ok(shows(short, t('circle.you.pay', locale, { round: '2', amount: TEN(locale) })));
    assert.ok(shows(short, t('circle.you.tooLittle', locale, { amount: TEN(locale) })));
    assert.deepEqual(stepButtons(short, locale), []);
    const enough = screen(locale, shown(round), connected(CAN, { balance: { kind: 'funded', testMoney: '10.0000000' } }));
    assert.ok(!shows(enough, t('circle.you.tooLittle', locale, { amount: TEN(locale) })));
    assert.deepEqual(stepButtons(enough, locale), [t('circle.action.pay', locale, { amount: TEN(locale) })]);

    // The member whose turn it is reads that the pot goes to them.
    assert.ok(shows(screen(locale, shown(round), connected(BORA)), t('circle.turnYou', locale)));
    // A member who has paid, and a wallet with no place: no button.
    const paid = screen(locale, shown(round), connected(ADA));
    assert.ok(shows(paid, t('circle.you.paid', locale, { round: '2' })));
    assert.deepEqual(stepButtons(paid, locale), []);
    const outsider = screen(locale, shown(round), connected(OUTSIDER));
    assert.ok(shows(outsider, t('circle.you.notMember', locale)));
    assert.deepEqual(stepButtons(outsider, locale), []);
  }
});

test('once the round’s time is up with a payment missing, anyone gets "End the circle" and a late member still gets Pay', () => {
  for (const locale of LANGUAGES) {
    const ends = START + DAY;
    const late = shown(circle({ paid: [BORA], now: ends, ends }));
    const member = screen(locale, late, connected(ADA));
    assert.ok(shows(member, t('circle.stage.timeUp', locale)));
    assert.ok(shows(member, t('circle.you.late', locale)));
    assert.ok(shows(member, t('circle.you.canEnd', locale)));
    assert.deepEqual(stepButtons(member, locale), [t('circle.action.pay', locale, { amount: TEN(locale) }), t('circle.action.closeRound', locale)]);
    assert.deepEqual(stepButtons(screen(locale, late, connected(OUTSIDER)), locale), [t('circle.action.closeRound', locale)]);
    // One second before the time is up, nobody is offered it.
    const inTime = shown(circle({ paid: [BORA], now: ends - 1, ends }));
    assert.deepEqual(stepButtons(screen(locale, inTime, connected(OUTSIDER)), locale), []);
    assert.deepEqual(stepButtons(screen(locale, inTime, connected(BORA)), locale), []);
  }
});

test('once everyone has paid, anyone may send the pot, and the member whose turn it is reads "Take the pot"', () => {
  for (const locale of LANGUAGES) {
    const ready = shown(circle({ round: 2, paid: [ADA, BORA, CAN] }));
    const other = screen(locale, ready, connected(CAN));
    assert.ok(shows(other, t('circle.stage.allPaid', locale)));
    assert.ok(shows(other, t('circle.you.potReady', locale, { amount: THIRTY(locale) })));
    assert.deepEqual(stepButtons(other, locale), [t('circle.action.payOut', locale, { member: shortAddress(BORA) })]);
    assert.deepEqual(stepButtons(screen(locale, ready, connected(OUTSIDER)), locale), [t('circle.action.payOut', locale, { member: shortAddress(BORA) })]);
    assert.deepEqual(stepButtons(screen(locale, ready, connected(BORA)), locale), [t('circle.action.takePot', locale)]);
  }
});

test('a complete circle offers nothing, and an ended one only "Take my payment back" to a member who can', () => {
  for (const locale of LANGUAGES) {
    const complete = screen(locale, shown(circle({ stage: 'Complete', round: 3 })), connected(ADA));
    assert.ok(shows(complete, t('circle.stage.complete', locale, { amount: THIRTY(locale) })));
    assert.ok(shows(complete, t('circle.you.complete', locale)));
    assert.ok(shows(complete, t('circle.stage.again', locale)), 'a complete circle does not say how another one begins');
    assert.deepEqual(stepButtons(complete, locale), []);

    const ended = shown(circle({ stage: 'Ended', round: 2, paid: [ADA, BORA], back: [ADA] }));
    const payer = screen(locale, ended, connected(BORA));
    assert.ok(shows(payer, t('circle.stage.ended', locale, { round: '2' })));
    assert.ok(shows(payer, t('circle.stage.again', locale)));
    assert.ok(shows(payer, t('circle.you.takeBack', locale, { amount: TEN(locale) })));
    for (const mark of ['circle.mark.tookBack', 'circle.mark.canTakeBack', 'circle.mark.didNotPay']) assert.ok(shows(payer, t(mark, locale)), mark);
    assert.deepEqual(stepButtons(payer, locale), [t('circle.action.takeBack', locale)]);
    const tookBack = screen(locale, ended, connected(ADA));
    assert.ok(shows(tookBack, t('circle.you.tookBack', locale)));
    assert.deepEqual(stepButtons(tookBack, locale), []);
    const notPaid = screen(locale, ended, connected(CAN));
    assert.ok(shows(notPaid, t('circle.you.nothingBack', locale)));
    assert.deepEqual(stepButtons(notPaid, locale), []);
  }
});

test('with no wallet connected, a circle shows whole and offers none of its steps', () => {
  for (const locale of LANGUAGES) {
    const ends = START + DAY;
    for (const value of [circle({ stage: 'Joining', wallets: [ADA], count: 3 }), circle({ paid: [BORA], now: ends, ends }), circle({ paid: [ADA, BORA, CAN] }), circle({ stage: 'Ended', paid: [ADA] })]) {
      const html = screen(locale, shown(value), hold({ wallet: { kind: 'ready', problem: null } }));
      assert.deepEqual(stepButtons(html, locale), [t('wallet.connect', locale)], value.stage);
      assert.ok(shows(html, shortAddress(ADA)));
    }
  }
});

/* ------------------------------------------------------------------------ */
/* The ring of seats                                                        */
/* ------------------------------------------------------------------------ */

/** The seats the ring drew, in order: the place, and how the seat is drawn. */
function ringSeats(html) {
  const ring = /<ol aria-hidden="true" class="circle-ring-seats">(.*?)<\/ol>/s.exec(html)?.[1];
  assert.notEqual(ring, undefined, 'no ring of seats was drawn, or it is not hidden from screen readers');
  return [...ring.matchAll(/<li class="circle-ring-seat" data-place="(\d+)"><span aria-hidden="true" class="circle-seat"([^>]*)>(\d+)<\/span>(.*?)<\/li>/gs)].map(([, place, look, number, more]) => {
    assert.equal(number, place, 'a seat shows another number than its place');
    const marks = ['filled', 'free', 'turn'].filter((mark) => look.includes(`data-${mark}=""`));
    return [Number(place), ...marks, ...(more === '' ? [] : [text(more).trim()])];
  });
}

/** How many seats the ring says it holds: the stylesheet sets the seats around the table by this number. */
const ringCount = (html) => Number(/class="circle-ring" data-count="(\d+)"/.exec(html)?.[1]);

test('the ring draws one seat for each place: gold for a payment in the pot, lit for the turn, dashed for a free place', () => {
  for (const locale of LANGUAGES) {
    const you = t('circle.member.you', locale);
    // The example: round 2 of 4, the first and third members have paid, the second takes the pot.
    const example = screen(locale, { kind: 'not-published' });
    assert.deepEqual(ringSeats(example), [[1, 'filled'], [2, 'turn'], [3, 'filled'], [4]]);
    assert.equal(ringCount(example), 4);
    // While members join: taken seats, then the free places, and the connected wallet's own seat under its word.
    const joining = screen(locale, shown(circle({ stage: 'Joining', wallets: [ADA, BORA], count: 5 })), connected(BORA));
    assert.deepEqual(ringSeats(joining), [[1], [2, you], [3, 'free'], [4, 'free'], [5, 'free']]);
    assert.equal(ringCount(joining), 5);
    // A running round: the member whose turn it is has paid too, so the lit seat is gold as well.
    const running = screen(locale, shown(circle({ round: 2, paid: [BORA, CAN] })), connected(ADA));
    assert.deepEqual(ringSeats(running), [[1, you], [2, 'filled', 'turn'], [3, 'filled']]);
    // After an early end: gold only where a payment is still inside. A complete circle: every seat gold.
    const ended = screen(locale, shown(circle({ stage: 'Ended', round: 2, paid: [ADA, BORA], back: [ADA] })));
    assert.deepEqual(ringSeats(ended), [[1], [2, 'filled'], [3]]);
    assert.deepEqual(ringSeats(screen(locale, shown(circle({ stage: 'Complete', round: 3 })))), [[1, 'filled'], [2, 'filled'], [3, 'filled']]);
    // With no wallet connected, no seat is marked as the reader's own.
    assert.ok(ringSeats(screen(locale, shown(circle({ paid: [BORA] })))).every((seat) => !seat.includes(you)));
    // The largest circle keeps every place.
    const twelve = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22].map((fill) => testAccount(fill).publicKey());
    const largest = screen(locale, shown(circle({ wallets: twelve, round: 12 })));
    assert.deepEqual(ringSeats(largest).map(([place]) => place), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.equal(ringCount(largest), 12);
  }
});

/** The key under the ring, as drawn: each small seat's look and the word beside it; `null` when no key is drawn. */
function ringKey(html) {
  const key = /<ul aria-hidden="true" class="circle-ring-key">(.*?)<\/ul>/s.exec(html)?.[1];
  if (key === undefined) return null;
  return [...key.matchAll(/<li><span class="circle-seat"([^>]*)><\/span>([^<]*)<\/li>/g)].map(([, look, words]) => [
    ...['filled', 'turn', 'free'].filter((name) => look.includes(`data-${name}=""`)),
    words,
  ]);
}

test('under the ring a key says what each look of a seat means, in the list’s own words, and only while it is true', () => {
  for (const locale of LANGUAGES) {
    const paid = ['filled', t('circle.mark.paid', locale)];
    const notPaid = [t('circle.mark.notPaid', locale)];
    const turn = ['turn', t('circle.mark.turn', locale)];
    // The example and a running round: gold, hollow and the lit seat, each named.
    assert.deepEqual(ringKey(screen(locale, { kind: 'not-published' })), [paid, notPaid, turn]);
    assert.deepEqual(ringKey(screen(locale, shown(circle({ round: 2, paid: [ADA] })), connected(CAN))), [paid, notPaid, turn]);
    // Once everyone has paid no seat is hollow, so the key does not name that look.
    assert.deepEqual(ringKey(screen(locale, shown(circle({ round: 2, paid: [ADA, BORA, CAN] })))), [paid, turn]);
    // While members join: only the free place, and nothing once every place is taken.
    assert.deepEqual(ringKey(screen(locale, shown(circle({ stage: 'Joining', wallets: [ADA, BORA], count: 5 })))), [['free', t('circle.member.freePlace', locale)]]);
    assert.equal(ringKey(screen(locale, shown(circle({ stage: 'Joining' })))), null);
    // A complete circle, an ended one and a circle that cannot be shown get no key.
    assert.equal(ringKey(screen(locale, shown(circle({ stage: 'Complete', round: 3 })))), null);
    assert.equal(ringKey(screen(locale, shown(circle({ stage: 'Ended', round: 2, paid: [ADA, BORA], back: [ADA] })))), null);
    assert.equal(ringKey(screen(locale, { kind: 'gone' })), null);
  }
});

test('the pot stands in the middle of the ring, and a circle that cannot be shown gets an empty table with no amount', () => {
  for (const locale of LANGUAGES) {
    const middleOf = (html) => /<div class="circle-ring-middle">(.*?)<\/div>/s.exec(html)?.[1] ?? '';
    const running = middleOf(screen(locale, shown(circle({ round: 2 }))));
    assert.ok(shows(running, t('circle.fact.pot', locale)) && shows(running, THIRTY(locale)));
    assert.ok(shows(running, t('circle.stage.round', locale, { round: '2', count: '3' })));
    // While members join there is no round to name.
    const joining = middleOf(screen(locale, shown(circle({ stage: 'Joining' }))));
    assert.ok(shows(joining, THIRTY(locale)) && !/<h3/.test(joining));
    for (const state of [{ kind: 'reading' }, { kind: 'gone' }, { kind: 'other-money' }, { kind: 'problem', problem: { ok: false, reason: 'unreachable' } }]) {
      const html = screen(locale, state);
      assert.equal(ringCount(html), 0, state.kind);
      assert.deepEqual(ringSeats(html), [], state.kind);
      assert.ok(!shows(html, t('circle.fact.pot', locale)) && !/test XLM/.test(text(middleOf(html))), `${state.kind}: an amount stands on an empty table`);
      assert.ok(!shows(html, t('circle.members.title', locale)), `${state.kind}: members were listed for a circle that is not shown`);
    }
  }
});

/* ------------------------------------------------------------------------ */
/* A step underway, and how it ended                                        */
/* ------------------------------------------------------------------------ */

test('while a step is underway its button says what it waits for, and every other button rests', () => {
  for (const locale of LANGUAGES) {
    const ends = START + DAY;
    const late = shown(circle({ paid: [BORA], now: ends, ends }));
    const html = screen(locale, late, connected(ADA, { busy: true }), { running: 'pay', stepWait: { stage: 'approving', slow: true }, readingNow: false });
    const drawn = buttons(html);
    assert.ok(drawn.every((button) => button.rests), `a button did not rest: ${JSON.stringify(drawn)}`);
    assert.ok(drawn.some((button) => button.words === t('wallet.stepApprove', locale)));
    assert.ok(!drawn.some((button) => button.words === t('circle.action.pay', locale, { amount: TEN(locale) })), 'the button underway kept its own words');
    assert.ok(drawn.some((button) => button.words === t('circle.action.closeRound', locale)), 'the other step lost its words');
    assert.ok(shows(html, t('wallet.freighterOpening', locale)));
    assert.ok(shows(html, t('wallet.freighterWhere', locale)));
    // "Read again" rests while a reading is underway too.
    const reading = screen(locale, late, connected(ADA), { readingNow: true });
    assert.ok(buttons(reading).find((button) => button.words === t('circle.readAgain', locale)).rests);
  }
});

test('a step that went through says so, and a refusal reads in its own words', () => {
  for (const locale of LANGUAGES) {
    const state = shown(circle({ paid: [BORA] }));
    const done = screen(locale, state, connected(BORA), { outcome: { ok: true, words: t('circle.done.pay', locale), hash: null } });
    assert.match(done, new RegExp(`<p[^>]*role="status"[^>]*>${t('circle.done.pay', locale)}</p>`));
    for (const code of [903, 909, 910, 912, 915, 10]) {
      const words = refusalWords({ reason: 'call-refused', code }, 'pay', locale);
      const refused = screen(locale, state, connected(ADA), { outcome: { ok: false, words, hash: null } });
      assert.ok(shows(refused, words), `${locale} ${code}`);
      assert.match(refused, /<p[^>]*role="alert"/);
      assert.ok(!refused.includes('stellar.expert'), 'a link was drawn for a step that never reached the network');
    }
    // A step that reached the network can be looked up on Stellar Expert's test network pages.
    const sent = screen(locale, state, connected(BORA), { outcome: { ok: true, words: t('circle.done.pay', locale), hash: 'cd'.repeat(32) } });
    assert.match(sent, /href="https:\/\/stellar\.expert\/explorer\/testnet\/tx\/(?:cd){32}"/);
    assert.ok(shows(sent, t('wallet.seeOnExplorer', locale)));
  }
});
