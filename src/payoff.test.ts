import { describe, expect, it } from 'vitest'
import { blackScholes, expirationProfile, payoff, positionGreeks, valueAt } from './payoff'
import type { Leg, Position } from './domain'

const front = '2027-01-15'
const back = '2027-06-18'
const make = (kind: Leg['kind'], strike: number, qty: number, expiry = front): Leg =>
  ({ kind, strike, qty, expiry, multiplier: 100, greeks: {}, source: '' })
const opts = { iv: .25, rate: .04, dividend: 0 }

describe('expiration payoff and bounds', () => {
  it('includes premium, multiplier, debit sign, downside bound and unlimited upside', () => {
    const legs = [make('call', 100, 2)]
    const profile = expirationProfile(legs, 500, opts)
    expect(profile).toMatchObject({ maxProfit: Infinity, maxLoss: 500, breakevens: [102.5], mixed: false })
    expect(payoff(legs, 500, 110)).toBe(1500)
    expect(expirationProfile([make('call', 100, -2)], -500, opts)).toMatchObject({ maxProfit: 500, maxLoss: Infinity, breakevens: [102.5] })
    expect(expirationProfile([make('put', 100, -1)], -250, opts)).toMatchObject({ maxProfit: 250, maxLoss: 9750, breakevens: [97.5] })
  })

  it('calculates an iron condor with unequal wings and the exact two breakevens', () => {
    const legs = [make('put', 85, 1), make('put', 95, -1), make('call', 110, -1), make('call', 125, 1)]
    const profile = expirationProfile(legs, -275, opts)
    expect(profile).toMatchObject({ maxProfit: 275, maxLoss: 1225, breakevens: [92.25, 112.75] })
    expect(profile.at(80)).toBe(-725)
    expect(profile.at(100)).toBe(275)
    expect(profile.at(140)).toBe(-1225)
  })

  it('computes butterfly extrema from exact strikes and handles a whole flat breakeven region', () => {
    const legs = [make('call', 90, 1), make('call', 100, -2), make('call', 110, 1)]
    const profile = expirationProfile(legs, 220, opts)
    expect(profile).toMatchObject({ maxProfit: 780, maxLoss: 220, breakevens: [92.2, 107.8] })
    expect(expirationProfile(legs, 0, opts)).toMatchObject({ flat: [{ from: 0, to: 90 }, { from: 110, to: Infinity }] })
  })

  it('keeps back-leg time value at the PMCC front expiry and solves the front-expiry break-even', () => {
    const legs = [make('call', 85, 1, back), make('call', 115, -1)]
    const profile = expirationProfile(legs, 1800, opts)
    expect(profile.mixed).toBe(true)
    expect(profile.expiry).toBe(front)
    expect(profile.breakevens).toHaveLength(1)
    expect(profile.at(profile.breakevens[0])).toBeCloseTo(0, 4)
    expect(profile.at(115)).toBeGreaterThan(payoff(legs, 1800, 115))
    expect(profile.maxProfit).toBeCloseTo(profile.at(115), 5)
    expect(profile.maxLoss).toBe(1800)
    expect(valueAt(legs, 1800, 115, '2027-01-01', opts, 14)).toBeCloseTo(profile.at(115))
  })
})

describe('Black–Scholes and Greeks', () => {
  it('matches standard European option values, delta signs and put–call parity', () => {
    const call = blackScholes('call', 100, 100, 365, .20, .05)
    const put = blackScholes('put', 100, 100, 365, .20, .05)
    expect(call.price).toBeCloseTo(10.4506, 4)
    expect(put.price).toBeCloseTo(5.5735, 4)
    expect(call.delta).toBeCloseTo(.6368, 4)
    expect(put.delta).toBeCloseTo(-.3632, 4)
    expect(call.price - put.price).toBeCloseTo(100 - 100 * Math.exp(-.05), 8)
    expect(blackScholes('call', 115, 100, 0, .20).price).toBe(15)
    expect(blackScholes('put', 0, 100, 365, .20, .05).price).toBeCloseTo(95.1229, 4)
  })

  it('weights supplied per-unit Greeks and falls back field by field, with scenarios repricing all option Greeks', () => {
    const when = '2027-01-01'
    const long = { ...make('call', 100, 2), greeks: { delta: .25 } }
    const short = make('call', 110, -1)
    const pos = { legs: [long, short], greeks: { rho: 4 } } as Position
    const greeks = positionGreeks(pos, 105, when, opts)
    const { delta } = blackScholes('call', 105, 110, 14, opts.iv, opts.rate, opts.dividend)
    expect(greeks).toMatchObject({ supplied: true, modeled: true, values: { rho: 4 } })
    expect(greeks.values.delta).toBeCloseTo(50 - 100 * delta)
    const scenario = positionGreeks(pos, 112, when, opts, 3, true)
    expect(scenario.supplied).toBe(false)
    expect(scenario.values.delta).not.toBeCloseTo(greeks.values.delta!)
  })
})
