/** How many sentences had no passage behind them, said before the answer is read (owner, 21 Dec 2026). */
export function unsupportedNumber(answer) {
  if (Number.isFinite(answer?.unsupportedCount)) return answer.unsupportedCount;
  return (Number(answer?.dropped) || 0) + (answer?.gaps ? 1 : 0);
}

