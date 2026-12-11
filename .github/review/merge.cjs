const { execFileSync } = require('node:child_process')
const { decision } = require('./policy.cjs')

const repo = 'repos/Alish-coding/digital-library'

function api(args) {
  return JSON.parse(execFileSync('gh', ['api', '--hostname', 'github.com', ...args], { encoding: 'utf8' }))
}

function mergeReviewed(number, checkOnly, request = api) {
  if (!/^[1-9]\d*$/.test(number)) throw Error('Enter a positive PR number.')
  if (request(['user']).login.toLowerCase() !== 'alish-coding') throw Error('Sign in as Ali first.')

  const path = repo + '/pulls/' + number
  const pr = request([path])
  if (pr.state !== 'open' || pr.draft) throw Error('The PR must be open and ready.')
  const sha = pr.head.sha
  const reviews = request(['--paginate', '--slurp', path + '/reviews?per_page=100']).flat()
  if (!decision(pr.user.login, sha, reviews)) throw Error('The required reviews are missing or out of order.')
  if (checkOnly) return 'Current reviews verified. No merge requested.'

  const result = request(['--method', 'PUT', path + '/merge', '-f', 'sha=' + sha, '-f', 'merge_method=merge'])
  if (!result.merged) throw Error(result.message || 'GitHub declined the merge.')
  return 'Merged ' + result.sha
}

module.exports = { mergeReviewed }
if (require.main === module) {
  try {
    const [number, mode, ...extra] = process.argv.slice(2)
    if (extra.length || !['--check', '--merge'].includes(mode)) throw Error('Choose --check or --merge.')
    console.log(mergeReviewed(number, mode === '--check'))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
