import { Lock, UsersRound } from 'lucide-react';

import { formatDecimal } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { CIRCLE_LIMITS } from '../lib/stellar/circle.ts';
import { formatTestMoney } from '../lib/stellar/network.ts';

import { CopyLine } from './circle-copy.tsx';

/**
 * What goes into each of the five values before the person publishes, with the
 * address of test XLM to copy, and the connected wallet's own address (`wallet`,
 * or `null`) for the organizer. Each value is named as Tellop's Stellar page
 * names it, so that the person finds it there.
 *
 * The page shows it only before the circle is published, under the example.
 */
export function PublishGuide(props: { readonly locale: Locale; readonly testMoneyContract: string; readonly wallet: string | null }) {
  const { locale, testMoneyContract, wallet } = props;
  const wholeTestMoney = (stroops: bigint) => formatDecimal(formatTestMoney(stroops), locale);
  return (
    <section aria-labelledby="circle-guide-title" className="circle-section">
      <div className="circle-section-head">
        <h2 className="circle-heading" id="circle-guide-title">
          {t('circle.guide.title', locale)}
        </h2>
        <p className="circle-section-lead">{t('circle.guide.intro', locale)}</p>
      </div>
      <dl className="circle-values">
        <div className="circle-value" data-wide="">
          <dt>{t('circle.value.organizer', locale)}</dt>
          <dd>
            <span>{t('circle.guide.organizer', locale)}</span>
            {wallet === null ? (
              <span>{t('circle.guide.organizerFind', locale)}</span>
            ) : (
              <>
                <span>{t('circle.guide.organizerConnected', locale)}</span>
                <CopyLine locale={locale} value={wallet} />
              </>
            )}
          </dd>
        </div>
        <div className="circle-value" data-wide="">
          <dt>{t('circle.value.moneyContract', locale)}</dt>
          <dd>
            <span>{t('circle.guide.moneyContract', locale)}</span>
            <CopyLine locale={locale} value={testMoneyContract} />
          </dd>
        </div>
        <div className="circle-value" data-long="">
          <dt>{t('circle.value.contribution', locale)}</dt>
          <dd>
            {t('circle.guide.contribution', locale, {
              least: wholeTestMoney(CIRCLE_LIMITS.lowestContribution),
              most: wholeTestMoney(CIRCLE_LIMITS.highestContribution),
            })}
          </dd>
        </div>
        <div className="circle-value">
          <dt>{t('circle.value.memberCount', locale)}</dt>
          <dd>
            {t('circle.guide.memberCount', locale, {
              least: String(CIRCLE_LIMITS.fewestMembers),
              most: String(CIRCLE_LIMITS.mostMembers),
            })}
          </dd>
        </div>
        <div className="circle-value">
          <dt>{t('circle.value.roundDays', locale)}</dt>
          <dd>
            {t('circle.guide.roundDays', locale, {
              least: String(CIRCLE_LIMITS.shortestRoundDays),
              most: String(CIRCLE_LIMITS.longestRoundDays),
            })}
          </dd>
        </div>
      </dl>
      <ul className="circle-asides">
        <li className="circle-aside">
          <Lock aria-hidden="true" />
          <p className="m-0">{t('circle.guide.after', locale)}</p>
        </li>
        <li className="circle-aside">
          <UsersRound aria-hidden="true" />
          <p className="m-0">{t('circle.guide.tryAlone', locale)}</p>
        </li>
      </ul>
    </section>
  );
}
