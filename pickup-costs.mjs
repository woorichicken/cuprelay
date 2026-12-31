// All monetary inputs and results are integer hundredths of one XLM.
function pickupTarget(contribution, cost) {
  if (contribution > 0) return Math.max(1, Math.ceil(cost / contribution))
  return contribution === 0 && cost === 0 ? 1 : null
}

export function pickupCosts({ cups, fee, wash, trip }) {
  for (const [value, min, max] of [
    [cups, 1, 10000],
    [fee, 0, 1100000],
    [wash, 0, 100000],
    [trip, 0, 1000000],
  ]) {
    if (!Number.isSafeInteger(value) || value < min || value > max) return null
  }
  const contribution = fee - wash
  // Show the larger share if two shops cannot divide a trip evenly.
  const share = Math.ceil(trip / 2)
  return {
    net: cups * contribution - trip,
    target: pickupTarget(contribution, trip),
    minimum: wash + Math.ceil(trip / cups),
    share,
    split: pickupTarget(contribution, share),
    rounded: trip % 2 !== 0,
  }
}
