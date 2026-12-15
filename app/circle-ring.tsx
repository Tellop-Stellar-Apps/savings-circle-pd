import type { ReactNode } from 'react';

import type { Seat, SeatLook } from './circle-view.ts';

/**
 * The ring of seats: the page's own picture of a savings circle. The members
 * sit around one round table, a seat turns gold when its payment is in the
 * pot, and the seat that takes this round's pot is lit. What goes in the
 * middle of the table (`children`) is the caller's: the pot, or a mark for a
 * circle that cannot be shown.
 *
 * It draws only what it is handed (`seatsOf` in `circle-view.ts` decides each
 * seat). Where a seat stands comes from two attributes, `data-count` on the
 * ring and `data-place` on the seat, which `globals.css` turns into an angle:
 * nothing here writes a style while the page draws.
 *
 * The seats are hidden from screen readers: the list of members says the same
 * in words. The middle is ordinary text. `you` is the word the ring writes
 * under the connected wallet's own seat. `RingKey` is the row under the ring
 * that says what each look of a seat means.
 */

/** One seat, as the ring and the list of members both draw it. */
export function SeatMark({ seat }: { readonly seat: Seat }) {
  return (
    <span
      aria-hidden="true"
      className="circle-seat"
      data-filled={seat.filled ? '' : undefined}
      data-free={seat.free ? '' : undefined}
      data-turn={seat.turn ? '' : undefined}
    >
      {seat.place}
    </span>
  );
}

/**
 * The key to the ring: one small seat for each look the ring uses now, with
 * the list's own word for it beside it. Hidden from screen readers, as the
 * seats are. With nothing to explain it draws nothing.
 */
export function RingKey({ items }: { readonly items: readonly { readonly look: SeatLook; readonly words: string }[] }) {
  if (items.length === 0) return null;
  return (
    <ul aria-hidden="true" className="circle-ring-key">
      {items.map((item) => (
        <li key={item.look}>
          <span
            className="circle-seat"
            data-filled={item.look === 'paid' ? '' : undefined}
            data-free={item.look === 'free' ? '' : undefined}
            data-turn={item.look === 'turn' ? '' : undefined}
          />
          {item.words}
        </li>
      ))}
    </ul>
  );
}

/** The table with its seats around it. With no seats it is an empty table. */
export function CircleRing(props: { readonly seats: readonly Seat[]; readonly you: string; readonly children: ReactNode }) {
  return (
    <div className="circle-ring" data-count={props.seats.length}>
      <div aria-hidden="true" className="circle-ring-table" />
      <ol aria-hidden="true" className="circle-ring-seats">
        {props.seats.map((seat) => (
          <li className="circle-ring-seat" data-place={seat.place} key={seat.place}>
            <SeatMark seat={seat} />
            {seat.you ? <span className="circle-seat-you">{props.you}</span> : null}
          </li>
        ))}
      </ol>
      <div className="circle-ring-middle">{props.children}</div>
    </div>
  );
}
