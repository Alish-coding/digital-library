const { decision } = require('./policy.cjs')

module.exports = async ({ github, context }) => {
  const repo = context.repo
  const pulls = await github.paginate(github.rest.pulls.list, { ...repo, state: 'open', per_page: 100 })
  // GitHub attaches a commit status to a SHA. All open PRs sharing it must pass.
  const allowed = new Map()
  for (const pr of pulls) {
    const reviews = await github.paginate(github.rest.pulls.listReviews, { ...repo, pull_number: pr.number })
    const sha = pr.head.sha
    const passed = decision(pr.user.login, sha, reviews)
    allowed.set(sha, (allowed.get(sha) ?? true) && passed)
  }
  for (const [sha, passed] of allowed) {
    const status = {
      context: 'Team review order', state: passed ? 'success' : 'pending',
      description: passed ? 'Required review order satisfied' : 'Waiting for the required reviews on this commit'
    }
    const current = await github.rest.repos.getCombinedStatusForRef({ ...repo, ref: sha })
    if (!current.data.statuses.some(item => item.context === status.context && item.state === status.state)) {
      await github.rest.repos.createCommitStatus({ ...repo, sha, ...status })
    }
  }
}
