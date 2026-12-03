const assert = require('node:assert/strict')
const { decision } = require('./policy.cjs')
const review = (login, id, state = 'APPROVED', commit_id = 'head') =>
  ({ user: { login }, id, state, commit_id, submitted_at: '2026-01-01T00:00:00Z' })
const ali = review('Alish-coding', 3)
assert.ok(decision('Alish-coding', 'head', []))
assert.ok(decision('nstrn3', 'head', [ali]))
assert.equal(decision('nstrn3', 'head', []), false)
for (const [author, peer] of [['moonshine-dev', 'alirezadsb'], ['alirezadsb', 'moonshine-dev']]) {
  const first = review(peer, 1)
  assert.ok(decision(author, 'head', [first, ali]))
  for (const invalid of [[ali], [first], [review(author, 1), ali], [ali, review(peer, 4)],
                         [review(peer, 1, 'APPROVED', 'old'), ali],
                         [first, ali, review(peer, 4, 'DISMISSED')]]) {
    assert.equal(decision(author, 'head', invalid), false)
  }
}
