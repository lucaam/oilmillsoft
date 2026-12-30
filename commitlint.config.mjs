// Conventional Commits for the commits and for the pull request titles: the "commitlint" job
// of .github/workflows/pr-title.yml lints the title, which becomes the squash commit on main
// and decides the release (feat: minor, fix: patch, !: major). Locally: the commit-msg hook
// of .pre-commit-config.yaml.
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'header-max-length': [2, 'always', 120],
    'body-max-line-length': [2, 'always', 120]
  }
}
