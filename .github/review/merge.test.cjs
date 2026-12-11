const assert = require('node:assert/strict')
const test = require('node:test')
const { mergeReviewed } = require('./merge.cjs')

function fixture() {
  const sha = 'reviewed-sha'
  const review = (login, id) => ({ user: { login }, commit_id: sha, state: 'APPROVED', id, submitted_at: '2026-01-01T00:00:00Z' })
  const peer = review('moonshine-dev', 1)
  const ali = review('Alish-coding', 2)
  const writes = []
  function request(args) {
    if (args[0] === 'user') return { login: 'Alish-coding' }
    if (args[0] === '--paginate') return [[peer], [ali]]
    if (args[0] === '--method') {
      writes.push(args)
      return { merged: true, sha }
    }
    return { state: 'open', draft: false, head: { sha }, user: { login: 'alirezadsb' } }
  }
  return { peer, ali, writes, request }
}

for (const reviewer of ['peer', 'ali']) {
  test('withdrawn ' + reviewer + ' approval blocks the final merge after a successful check', () => {
    const f = fixture()
    mergeReviewed('12', true, f.request)
    f[reviewer].state = 'DISMISSED'
    assert.throws(() => mergeReviewed('12', false, f.request), /required reviews/)
    assert.equal(f.writes.length, 0)
  })
}

test('the merge is bound to the reviewed commit', () => {
  const f = fixture()
  mergeReviewed('12', false, f.request)
  assert.equal(f.writes.length, 1)
  assert.ok(f.writes[0].includes('sha=reviewed-sha'))
})
