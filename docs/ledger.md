# Ledger contract

The source Apple Numbers workbook contains **Summary**, **Trades**, **Daily Log**, **Cash Ledger**, and **Lessons**. The inspected workbook had a starting deposit and an empty trading history. The status and leg formats below describe what the dashboard accepts. GrokBot has yet to populate examples in the source file.

## Exact headers

| Sheet | Headers in workbook order |
| --- | --- |
| Trades | `Trade ID`, `Date opened (PT)`, `Ticker`, `Exchange`, `Currency`, `Strategy`, `Legs`, `Qty / contracts`, `Multiplier`, `Entry type`, `Entry price`, `Fees`, `Cost basis / net credit`, `Max loss`, `Max profit`, `Breakeven`, `PoP at entry`, `Thesis`, `Planned exit / stop / target`, `Status`, `Close date`, `Exit price`, `Exit fees`, `Realized P&L`, `Notes` |
| Daily Log | `Date`, `Trade ID`, `Ticker`, `Underlying price`, `Position mark (mid)`, `Market value`, `Unrealized P&L $`, `Unrealized P&L %`, `Days to expiry`, `Note` |
| Cash Ledger | `Entry ID`, `Date`, `Description`, `CAD change`, `USD change`, `CAD balance`, `USD balance` |
| Summary | The importer reads labels for `Starting balance (CAD)`, `Starting balance (USD)`, `CAD cash`, `USD cash`, `Total equity (CAD)` and its FX annotation, and `Last updated`. |
| Lessons | `Date`, `Trade ID`, `What happened`, `Lesson` |

For CSV, export the Trades table. To include current marks and account inputs, flatten the latest mark onto each relevant trade row and add any of `Underlying price`, `Position mark (mid)`, `Market value`, `Unrealized P&L $`, `Mark date`, `Days to expiry`, `IV`, `CAD cash`, `USD cash`, `Starting balance (CAD)`, `Starting balance (USD)`, and `USD/CAD FX`. Account values can appear once on a populated row. Import the full workbook to preserve separate daily marks and cash records.

## Status and grouping

- `Open` and `Active` appear in Positions. `Closed`, `Expired`, `Assigned`, and `Exercised` enter realized performance when P&L is available. `Cancelled` and unknown statuses remain visible in History outside performance calculations. Blank status cells with a close date are treated as closed. Other blank statuses appear as unknown.
- A Trades row can represent a whole strategy. In a single `Legs` cell, use text such as `Long 1 220 Call 2027-03-19 @ 43; Short 1 275 Call 2026-12-18 @ 4.4`, `Long 100 shares`, or an array of leg objects with `type`, `side`, `qty`, `strike`, `expiry`, and optional `entry`, `multiplier`, `IV`, or Greeks. Option multipliers default to 100 and stocks default to 1. Per-leg multipliers may be provided in JSON.
- For separate leg rows, add `Trade group ID`, `Option type`, `Side`, `Strike`, `Expiry`, and per-leg `Entry price`. The app groups within ticker and currency by explicit group ID, shared structured trade ID, or exact Pacific entry timestamp for structured leg rows. A same-day date by itself does not imply a group. The payoff for a partly closed position reflects the remaining legs. A historical position shows the original entry structure.
- Expiration and trade dates accept ISO, typed spreadsheet dates, or North American month-first dates. A date with an offset converts to Pacific Time. A timestamp without an offset is interpreted as Pacific wall time. `.TO` and other recognized Canadian exchange suffixes are CAD by default. The Currency column takes precedence.
- Keep `Legs` text readable if a format changes. Unparsed legs stay visible in trade details, with a note in Settings. Provide structured legs to enable the payoff model.

## Reporting

- Cost basis is positive for a debit and negative for a net credit. Reported trade basis and P&L take precedence. If missing, basis is signed entry premium × quantity × multiplier + entry fees. For a complete multi-leg entry without a net premium, basis uses the signed sum of leg premiums plus entry fees.
- Workbook credit positions have a negative market value equal to the cost-to-close. Open P&L uses the latest eligible mark per trade and otherwise uses an inline value if available. When a reported P&L is absent, open P&L is signed market value minus signed cost basis. Close P&L falls back to signed exit proceeds less exit fees and cost basis.
- CAD account value equals CAD cash plus signed CAD positions, plus the USD cash and signed USD positions translated at the reporting FX rate. Latest cash balances have priority. Where only the starting balance and complete P&L are present, the app shows an estimate without unobserved cash flows. Settings can supply a starting balance or override FX. The app does not initiate currency conversions or charge modeled conversion fees. CAD display amounts and historical chart points use the snapshot reporting FX rate. The USD badge identifies the original trade currency. When a starting balance is absent, the dashboard assumes C$10,000 and zero starting USD.
- Win rate is profitable completed positions divided by scored completed positions, including zero-P&L closes in the denominator. Profit factor is gross gains divided by gross losses in CAD. The equity curve accumulates realized P&L by close date. YTD starts at zero on January 1 and sums closes for the year. The strategy chart combines realized and latest open P&L. CAD/USD exposure compares gross marked open row value in CAD equivalents. Missing P&L, mark, and FX inputs may leave totals unavailable.
- Payoff uses entry basis, including available entry fees. Same-expiry extrema and breakevens come from the piecewise intrinsic payoff over underlying prices at or above zero. A PMCC or other mixed-expiry structure shows the first expiry with remaining legs marked using Black–Scholes, so its bounds and breakevens are estimates for that date. A PMCC is not modeled through assignment or subsequent rolls. T+0 takes today in Pacific Time for open trades and the entry date for historical trades when known.
- Top-level Greeks in a whole-position row are net. In structured rows or leg JSON, Greeks are per unit and get weighted by signed quantity and multiplier. Where missing, the model supplies European Black–Scholes Greeks. Theta is per calendar day, and vega and rho are per percentage-point change. The risk-free rate, dividend yield and fallback IV are editable. The IV slider moves supplied per-leg IVs in parallel. Early exercise and discrete dividends are outside the model.
