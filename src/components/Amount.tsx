import { Fragment } from 'react';
import { money } from '../shared/format';
/** Keep three-digit groups and the currency sign intact when enlarged text needs another line. */
function FormattedAmount({ text }: { text: string }) {
  const groups = text.split('.');
  return (
    <span className="money-amount">
      {groups.map((group, index) => (
        <Fragment key={index}>
          <span className="money-group">
            {group}
            {index < groups.length - 1 ? '.' : ''}
          </span>
          {index < groups.length - 1 && <wbr />}
        </Fragment>
      ))}
    </span>
  );
}
export function Amount({ value }: { value: number }) {
  return <FormattedAmount text={money(value)} />;
}
/** Presentation only: preserve every original character, without parsing/recomputing money. */
export function MoneyText({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/([-+−]?\d{1,3}(?:\.\d{3})*\u00a0₫)/g)
        .map((part, index) =>
          part.endsWith('\u00a0₫') ? (
            <FormattedAmount key={index} text={part} />
          ) : (
            <Fragment key={index}>{part}</Fragment>
          ),
        )}
    </>
  );
}
