/**
 * Shared number formatters. Every fiat/BTC figure in the UI goes through
 * these so separators, decimals, and the BTC suffix are consistent.
 */
export function fmt$(n: number): string {
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

export function btc(n: number): string {
  return `${n.toLocaleString(undefined, { minimumFractionDigits: 8, maximumFractionDigits: 8 })} BTC`
}
