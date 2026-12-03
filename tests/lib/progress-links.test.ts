import { describe, expect, it } from 'vitest'
import { shouldTrackAnchorClick, shouldTrackRequest, type AnchorClick } from '@/lib/progress/links'

const CURRENT = 'https://app.example.com/acme/work-orders?status=new_report#top'

function click(overrides: Partial<AnchorClick> = {}): AnchorClick {
  return {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    href: '/acme/fault-reports',
    target: null,
    download: false,
    noProgress: false,
    ...overrides,
  }
}

describe('shouldTrackAnchorClick', () => {
  it('tracks a plain left click on an in-app page link', () => {
    expect(shouldTrackAnchorClick(click(), CURRENT)).toBe(true)
    expect(shouldTrackAnchorClick(click({ href: 'https://app.example.com/acme' }), CURRENT)).toBe(true)
    expect(shouldTrackAnchorClick(click({ target: '_self' }), CURRENT)).toBe(true)
  })

  it('tracks a change of the query string on the same page', () => {
    expect(shouldTrackAnchorClick(click({ href: '/acme/work-orders?status=completed' }), CURRENT)).toBe(true)
    expect(shouldTrackAnchorClick(click({ href: '/acme/work-orders' }), CURRENT)).toBe(true)
  })

  it('ignores the same page and hash-only links', () => {
    expect(shouldTrackAnchorClick(click({ href: '/acme/work-orders?status=new_report' }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ href: '/acme/work-orders?status=new_report#details' }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ href: '#details' }), CURRENT)).toBe(false)
  })

  it('ignores modified clicks, other buttons, new tabs and downloads', () => {
    expect(shouldTrackAnchorClick(click({ metaKey: true }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ ctrlKey: true }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ shiftKey: true }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ altKey: true }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ button: 1 }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ target: '_blank' }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ download: true }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ noProgress: true }), CURRENT)).toBe(false)
  })

  it('ignores other sites, other protocols and API links', () => {
    expect(shouldTrackAnchorClick(click({ href: 'https://example.org/page' }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ href: 'mailto:help@example.com' }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ href: 'tel:+6321234567' }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ href: 'javascript:void(0)' }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ href: '/api/pdf/123/report' }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ href: '/api' }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ href: null }), CURRENT)).toBe(false)
    expect(shouldTrackAnchorClick(click({ href: '' }), CURRENT)).toBe(false)
  })

  it('still tracks pages whose path merely starts with "api"', () => {
    expect(shouldTrackAnchorClick(click({ href: '/apiary/work-orders' }), CURRENT)).toBe(true)
  })
})

describe('shouldTrackRequest', () => {
  const ORIGIN = 'https://app.example.com'

  it('tracks same-origin API requests that change something', () => {
    expect(shouldTrackRequest('/api/work-orders/1/assign', { method: 'POST' }, ORIGIN)).toBe(true)
    expect(shouldTrackRequest('/api/properties/acme/roles/1', { method: 'patch' }, ORIGIN)).toBe(true)
    expect(shouldTrackRequest(new URL('/api/x', ORIGIN), { method: 'DELETE' }, ORIGIN)).toBe(true)
    expect(shouldTrackRequest(new Request(`${ORIGIN}/api/x`, { method: 'PUT' }), undefined, ORIGIN)).toBe(true)
  })

  it('does not track reads', () => {
    expect(shouldTrackRequest('/api/properties/acme/notifications', undefined, ORIGIN)).toBe(false)
    expect(shouldTrackRequest('/api/x', { method: 'GET' }, ORIGIN)).toBe(false)
    expect(shouldTrackRequest('/api/x', { method: 'HEAD' }, ORIGIN)).toBe(false)
  })

  it('does not track pages, other origins or opted-out requests', () => {
    expect(shouldTrackRequest('/acme/work-orders', { method: 'POST' }, ORIGIN)).toBe(false)
    expect(shouldTrackRequest('https://project.supabase.co/auth/v1/token', { method: 'POST' }, ORIGIN)).toBe(false)
    expect(shouldTrackRequest('/api/x', { method: 'POST', headers: { 'x-no-progress': '1' } }, ORIGIN)).toBe(false)
    expect(shouldTrackRequest('/api/x', { method: 'POST', headers: new Headers({ 'X-No-Progress': '1' }) }, ORIGIN)).toBe(false)
  })
})
