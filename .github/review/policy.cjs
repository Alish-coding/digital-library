const owner = 'alish-coding'
const peers = { alirezadsb: 'moonshine-dev', 'moonshine-dev': 'alirezadsb' }

function decision(author, sha, reviews) {
  author = author.toLowerCase()
  if (author === owner) return true
  const latest = new Map()
  for (const review of reviews) {
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) {
      latest.set(review.user.login.toLowerCase(), review)
    }
  }
  function approval(login) {
    const review = latest.get(login)
    return review?.state === 'APPROVED' && review.commit_id === sha ? review : null
  }
  const final = approval(owner)
  if (!final) return false
  if (!Object.hasOwn(peers, author)) return true
  const peer = approval(peers[author])
  return Boolean(peer && (peer.submitted_at < final.submitted_at ||
    (peer.submitted_at === final.submitted_at && peer.id < final.id)))
}

module.exports = { decision }
