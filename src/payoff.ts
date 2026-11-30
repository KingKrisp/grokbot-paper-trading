import { dayDiff, greekKeys, type Greek, type Leg, type Position } from './domain'

const SQRT_2PI = Math.sqrt(2 * Math.PI)
const pdf = (x: number) => Math.exp(-x * x / 2) / SQRT_2PI
function cdf(x: number) {
  const t = 1 / (1 + .2316419 * Math.abs(x))
  const tail = pdf(x) * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x < 0 ? tail : 1 - tail
}
export const intrinsic = (kind: Leg['kind'], spot: number, strike = 0) =>
  kind === 'stock' ? spot : Math.max(0, kind === 'call' ? spot - strike : strike - spot)

export function blackScholes(kind: 'call' | 'put', spot: number, strike: number, dte: number, iv: number, rate = .04, dividend = 0) {
  const call = kind === 'call'
  if (dte <= 0) {
    const delta = call ? Number(spot > strike) : -Number(spot < strike)
    return { price: intrinsic(kind, spot, strike), delta, gamma: 0, theta: 0, vega: 0, rho: 0 }
  }
  const t = dte / 365
  const r = Math.exp(-rate * t)
  const q = Math.exp(-dividend * t)
  if (spot <= 0 || iv <= 0) {
    const discounted = spot * q - strike * r
    const active = call ? discounted > 0 : discounted < 0
    const sign = call ? 1 : -1
    return { price: Math.max(0, sign * discounted), delta: active ? sign * q : 0, gamma: 0,
      theta: active ? sign * (dividend * spot * q - rate * strike * r) / 365 : 0, vega: 0,
      rho: active ? sign * strike * t * r / 100 : 0 }
  }
  const sqrtT = Math.sqrt(t)
  const d1 = (Math.log(spot / strike) + (rate - dividend + iv ** 2 / 2) * t) / (iv * sqrtT)
  const d2 = d1 - iv * sqrtT
  const sign = call ? 1 : -1
  const n1 = cdf(sign * d1)
  const n2 = cdf(sign * d2)
  const density = pdf(d1)
  return {
    price: Math.max(0, sign * (spot * q * n1 - strike * r * n2)),
    delta: sign * q * n1,
    gamma: q * density / (spot * iv * sqrtT),
    theta: (-spot * q * density * iv / (2 * sqrtT) + sign * (dividend * spot * q * n1 - rate * strike * r * n2)) / 365,
    vega: spot * q * density * sqrtT / 100,
    rho: sign * strike * t * r * n2 / 100,
  }
}

export interface ModelOptions { iv: number; rate: number; dividend: number; baseIV?: number }
const weighted = (leg: Leg) => leg.qty * leg.multiplier
const sortedUnique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b)
const toNearest = (values: number[], epsilon = 0.00001) =>
  sortedUnique(values).filter((value, i, sorted) => !i || value - sorted[i - 1] > epsilon)

export function payoff(legs: Leg[], basis: number, spot: number) {
  return legs.reduce((total, leg) => total + weighted(leg) * intrinsic(leg.kind, spot, leg.strike), -basis)
}

function reprice(leg: Leg, spot: number, dte: number, options: ModelOptions) {
  const iv = leg.iv === undefined ? options.iv : Math.max(.001, leg.iv + options.iv - (options.baseIV ?? options.iv))
  return blackScholes(leg.kind as 'call' | 'put', spot, leg.strike!, dte, iv, options.rate, options.dividend)
}

export function valueAt(legs: Leg[], basis: number, spot: number, when: string, options: ModelOptions, elapsed = 0) {
  return legs.reduce((total, leg) => {
    const price = leg.kind === 'stock' ? spot : reprice(leg, spot, dayDiff(when, leg.expiry!) - elapsed, options).price
    return total + weighted(leg) * price
  }, -basis)
}

export function positionGreeks(position: Position, spot: number, when: string, options: ModelOptions, elapsed = 0, scenario = false) {
  if (!position.legs.length) return { values: position.greeks, modeled: false, supplied: Object.keys(position.greeks).length > 0 }
  let modeled = false
  let supplied = false
  const values = Object.fromEntries(greekKeys.map(key => {
    const reported = scenario ? undefined : position.greeks[key]
    if (reported !== undefined) {
      supplied = true
      return [key, reported]
    }
    let sum = 0
    for (const leg of position.legs) {
      const fromSheet = scenario ? undefined : leg.greeks[key]
      if (fromSheet !== undefined) supplied = true
      else if (leg.kind !== 'stock') modeled = true
      sum += weighted(leg) * (fromSheet ?? (leg.kind === 'stock' ? Number(key === 'delta') :
        reprice(leg, spot, dayDiff(when, leg.expiry!) - elapsed, options)[key]))
    }
    return [key, sum]
  })) as Record<Greek, number>
  return { values, modeled, supplied }
}

function root(func: (x: number) => number, a: number, b: number) {
  let low = a
  let high = b
  const sign = Math.sign(func(low))
  for (let i = 0; i < 55 && high - low > 1e-8; i++) {
    const mid = (low + high) / 2
    if (Math.sign(func(mid)) === sign) low = mid
    else high = mid
  }
  return (low + high) / 2
}

export function expirationProfile(legs: Leg[], basis: number, options: ModelOptions) {
  const expiries = [...new Set(legs.flatMap(leg => leg.expiry ?? []))].sort()
  const expiry = expiries[0]
  const mixed = expiries.length > 1
  const strikes = sortedUnique(legs.flatMap(leg => leg.strike ?? []))
  const at = (spot: number) => mixed ? valueAt(legs, basis, spot, expiry, options) : payoff(legs, basis, spot)
  const slope = legs.reduce((sum, leg) => leg.kind === 'put' ? sum :
    sum + weighted(leg) * (mixed && leg.kind === 'call' ? Math.exp(-options.dividend * dayDiff(expiry, leg.expiry!) / 365) : 1), 0)
  const knee = strikes.at(-1) ?? 0
  let nodes = [0, ...strikes]
  if (mixed) {
    const far = Math.max(1, knee) * 1024
    const derivative = (spot: number) => legs.reduce((total, leg) => {
      if (leg.kind === 'stock') return total + weighted(leg)
      return total + weighted(leg) * reprice(leg, spot, dayDiff(expiry, leg.expiry!), options).delta
    }, 0)
    const bounds = sortedUnique([...nodes, far])
    for (let segment = 1; segment < bounds.length; segment++) {
      const left = bounds[segment - 1]
      const right = bounds[segment]
      const samples = Array.from({ length: 96 }, (_, i) => left + (right - left) *
        (segment === bounds.length - 1 ? (i / 96) ** 4 : i / 96)).concat(right)
      for (let i = 1; i < samples.length; i++) {
        const a = samples[i - 1] + 1e-9
        const b = samples[i] - 1e-9
        if (derivative(a) * derivative(b) < -1e-16) nodes.push(root(derivative, a, b))
      }
    }
    nodes = toNearest([...nodes, far])
  }
  const values = nodes.map(at)
  const edge = nodes.at(-1)!
  const edgeValue = values.at(-1)!
  const epsilon = 1e-6
  const zero = (value: number) => Math.abs(value) < epsilon
  const breakevens: number[] = []
  const intervals: { from: number; to: number }[] = []
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]
    const va = values[i]
    if (zero(va)) breakevens.push(a)
    if (i === nodes.length - 1) break
    const b = nodes[i + 1]
    const vb = values[i + 1]
    if (zero(va) && zero(vb) && zero(at((a + b) / 2))) intervals.push({ from: a, to: b })
    if (va * vb < -(epsilon ** 2)) breakevens.push(mixed ? root(at, a, b) : a - va * (b - a) / (vb - va))
  }
  if (Math.abs(slope) > epsilon) {
    const tailRoot = edge - edgeValue / slope
    if (tailRoot > edge + epsilon) breakevens.push(tailRoot)
  } else if (zero(edgeValue) && (!mixed || zero(at(edge * 2)))) intervals.push({ from: edge, to: Infinity })
  const flat: typeof intervals = []
  for (const interval of intervals) {
    const last = flat.at(-1)
    if (last && last.to === interval.from) last.to = interval.to
    else flat.push(interval)
  }
  return {
    expiry, mixed, at, strikes,
    maxProfit: slope > epsilon ? Infinity : Math.max(...values, 0),
    maxLoss: slope < -epsilon ? Infinity : Math.max(-Math.min(...values), 0),
    breakevens: toNearest(breakevens).filter(point => !flat.some(interval => point >= interval.from && point <= interval.to)),
    flat,
  }
}
