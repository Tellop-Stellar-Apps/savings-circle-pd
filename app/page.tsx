import { DoorOpen, Undo2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';

import { getLocale, t } from '../lib/i18n/index.js';
import { TEST_MONEY_CONTRACT } from '../lib/stellar/deployment.ts';
import { loadContractRecord } from '../lib/stellar/server.ts';

import { CircleArea } from './circle-area.tsx';

/**
 * The first page: a savings circle, the Turkish "altın günü", on Stellar's
 * test network. It opens with the name, one sentence on what the app is, one
 * on what it shows about Stellar and the line about test XLM, beside the
 * circle at its table (`circle-area.tsx`, which is handed that opening and
 * draws it in its first column). Under the working part come how a circle
 * works in five steps, and what the contract cannot do for its members.
 *
 * `data-tellop-app-marker` is what Tellop's health probe looks for: a page that
 * renders it has really mounted. Keep it on the outermost element of the first
 * page.
 *
 * The circle's contract is in `contracts/circle/`. Its address comes only from
 * its record, which Tellop writes when the person publishes it: this page reads
 * that record on every request (never imports it: it is not there until then)
 * and hands the address down, or `null` before publishing. It also hands down
 * the kit's own address of test XLM, which the person copies into the
 * contract's values and which the page holds a published circle to. The server
 * reaches no network.
 */
export const dynamic = 'force-dynamic';

export default async function Page() {
  const locale = getLocale();
  const record = await loadContractRecord('circle');
  const contractId = record.published ? record.contractId : null;
  /** How a circle works, in order: a few words to find the step by, and one or two sentences. */
  const steps = [
    { name: t('circle.how.publishTitle', locale), words: t('circle.how.publish', locale) },
    { name: t('circle.how.joinTitle', locale), words: t('circle.how.join', locale) },
    { name: t('circle.how.payTitle', locale), words: t('circle.how.pay', locale) },
    { name: t('circle.how.potTitle', locale), words: t('circle.how.pot', locale) },
    { name: t('circle.how.lateTitle', locale), words: t('circle.how.late', locale) },
  ];

  return (
    <main className="circle-page" data-tellop-app-marker="ok">
      <div className="circle-shell">
        <CircleArea contractId={contractId} locale={locale} testMoneyContract={TEST_MONEY_CONTRACT}>
          <header className="circle-opening">
            <Badge className="circle-network" variant="outline">
              {t('stellar.testNetwork', locale)}
            </Badge>
            <h1 className="circle-title">{t('app.title', locale)}</h1>
            <p className="circle-lead">{t('app.tagline', locale)}</p>
            <p className="circle-sublead">{t('circle.opening.stellar', locale)}</p>
            <p className="circle-test-money">{t('stellar.testMoneyApp', locale)}</p>
          </header>
        </CircleArea>

        <div className="circle-about">
          <section aria-labelledby="circle-how-title" className="circle-section">
            <h2 className="circle-heading" id="circle-how-title">
              {t('circle.how.title', locale)}
            </h2>
            <ol className="circle-steps">
              {steps.map((step, at) => (
                <li className="circle-step" key={step.name}>
                  <span aria-hidden="true" className="circle-coin">
                    {at + 1}
                  </span>
                  <div className="circle-step-body">
                    <h3 className="circle-subtitle">{step.name}</h3>
                    <p className="m-0">{step.words}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="circle-trust-title" className="circle-section circle-about-aside">
            <h2 className="circle-heading" id="circle-trust-title">
              {t('circle.trust.title', locale)}
            </h2>
            <ul className="circle-limits">
              <li className="circle-limit">
                <Undo2 aria-hidden="true" />
                <div className="circle-step-body">
                  <h3 className="circle-subtitle">{t('circle.trust.earlyTitle', locale)}</h3>
                  <p className="m-0">{t('circle.trust.early', locale)}</p>
                </div>
              </li>
              <li className="circle-limit">
                <DoorOpen aria-hidden="true" />
                <div className="circle-step-body">
                  <h3 className="circle-subtitle">{t('circle.trust.openTitle', locale)}</h3>
                  <p className="m-0">{t('circle.trust.open', locale)}</p>
                </div>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </main>
  );
}
