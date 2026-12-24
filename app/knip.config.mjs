/** @type {import('knip').KnipConfig} */
const strict = process.env.KNIP_STRICT === '1'

export default {
  entry: ['src/main.tsx', 'scripts/*.ts', 'src/routes/**/*.tsx', 'src/**/*.test.ts'],
  // Loaded by name in project.inlang/settings.json.
  ignoreDependencies: ['@inlang/plugin-message-format'],
  rules: {
    files: 'error',
    dependencies: 'error',
    devDependencies: 'error',
    unlisted: 'error',
    binaries: 'error',
    exports: strict ? 'error' : 'warn',
    types: strict ? 'error' : 'warn',
    enumMembers: strict ? 'error' : 'warn',
    duplicates: 'warn',
  },
}
