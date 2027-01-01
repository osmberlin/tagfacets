#!/usr/bin/env bun
import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
/**
 * Builds the experiment and uploads it to the web space. `docs/release.md` explains every step.
 *
 *     bun scripts/release.ts build              # release/site: everything as it will lie on the server
 *     bun scripts/release.ts preview            # that folder in the browser, on this computer
 *     bun scripts/release.ts upload             # to the web space by FTPS, then the checks
 *     bun scripts/release.ts check [address]    # only the checks
 *     bun scripts/release.ts back               # go back to the release before
 */
import { $ } from 'bun'

const root = path.resolve(import.meta.dirname, '..')
const out = path.join(root, 'release')
const site = path.join(out, 'site')
/** `release.config.json` is public: server, user and password lie in the keychain of the Mac. `RELEASE_CONFIG` names another file, to rehearse. */
const config: {
  address: string
  keychain: string
  datasets: string[]
} = await Bun.file(
  process.env.RELEASE_CONFIG ?? path.join(import.meta.dirname, 'release.config.json'),
).json()

const say = (text: string) => console.log(`• ${text}`)
const fail = (text: string): never => {
  console.error(`✗ ${text}`)
  process.exit(1)
}

const filesIn = async (folder: string) =>
  (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .toSorted()

const hashOf = async (folder: string, files: string[]) => {
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(`${file}\n`)
    for await (const piece of Bun.file(path.join(folder, file)).stream()) hash.update(piece)
  }
  return hash.digest('hex').slice(0, 8)
}

const commit = () => $`git -C ${root} rev-parse HEAD`.text()

const build = async () => {
  $.cwd(root)
  const changes = await $`git status --porcelain`.text()
  if (changes) say('there are changes without a commit, fine for a preview')
  await rm(path.join(out, 'commit'), { force: true })
  await rm(site, { recursive: true, force: true })
  await mkdir(path.join(site, 'data'), { recursive: true })

  say('building the app')
  await $`bun install --frozen-lockfile && bun run build`.cwd(path.join(root, 'app')).quiet()
  await cp(path.join(root, 'php/public'), path.join(site, 'public'), { recursive: true })
  await cp(path.join(root, 'app/dist'), path.join(site, 'public'), {
    recursive: true,
    filter: (file) => !file.endsWith('.map'),
  })

  say(`checking the data: ${config.datasets.join(', ')}`)
  const names = [...config.datasets.map((id) => `${id}.tagfacets`), 'wiki.json'].toSorted()
  const data = path.join(root, 'data')
  for (const name of names)
    if (!(await Bun.file(path.join(data, name)).exists())) fail(`data/${name} is missing`)
  await $`cargo build --release --quiet`
  for (const id of config.datasets)
    await $`target/release/tagfacets verify ${`data/${id}.tagfacets`}`.quiet()
  const dataId = `${new Date().toISOString().slice(0, 10)}-${await hashOf(data, names)}`
  // The same data keeps its folder, so that a change of the app alone uploads no data.
  const known = (await readdir(out)).find(
    (name) => name.startsWith('data-') && name.endsWith(dataId.slice(-9)),
  )
  const folder = known?.slice('data-'.length) ?? dataId
  await Bun.write(path.join(out, `data-${folder}`), '')
  await mkdir(path.join(site, 'data', folder))
  // `-c` clones on APFS: no second copy on the disk.
  for (const name of names)
    await $`cp -c ${path.join(data, name)} ${path.join(site, 'data', folder, name)}`
  const php = path.join(root, 'php/src')
  const program = await hashOf(php, await filesIn(php))
  await cp(php, path.join(site, 'src', program), { recursive: true })
  await Bun.write(path.join(site, 'data/live'), `${folder} ${program}\n`)

  // A second lock: the document root is `public`, so these are not reachable anyway.
  for (const name of ['src', 'data', 'cache'])
    await Bun.write(path.join(site, name, '.htaccess'), 'Require all denied\n')
  if (!changes) await Bun.write(path.join(out, 'commit'), await commit())
  say(`release/site is ready: data ${folder}, program ${program}`)
}

const preview = async () => {
  if (!(await Bun.file(path.join(site, 'data/live')).exists())) fail('run `build` first')
  say('http://127.0.0.1:8093, stop with Ctrl-C')
  await $`php -d opcache.enable_cli=1 -S 127.0.0.1:8093 -t ${path.join(site, 'public')} ${path.join(root, 'php/dev-router.php')}`
    .env({ ...process.env, PHP_CLI_SERVER_WORKERS: '4' })
    .nothrow()
}

/**
 * One call of curl for FTPS, with one block of options for each transfer. Everything goes through stdin, so that no
 * other program can see the login. `ssl-reqd`: never without encryption, and curl checks the certificate.
 */
const ftp = async (transfers: string[][], { quiet = false } = {}) => {
  const quoted = (text: string) => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
  const { host, user, password } = await account()
  const login = `user = ${quoted(`${user}:${password}`)}`
  const always = [
    'ssl-reqd',
    // With TLS 1.3, curl of macOS and the server of ALL-INKL.COM break off small files ("426").
    'tls-max = 1.2',
    'silent',
    'show-error',
    'connect-timeout = 20',
    'speed-time = 60',
    'speed-limit = 1',
    login,
  ]
  const lines = transfers.map((options) =>
    [
      ...always,
      ...options
        .map((option) => option.replace(`url = ${server}`, `url = ftp://${host}/`))
        .map((option) => option.replace(/ = (.*)$/s, (_, value) => ` = ${quoted(value)}`)),
    ].join('\n'),
  )
  const run = await $`curl --fail-early --config - < ${new Response(lines.join('\nnext\n'))}`
    .quiet()
    .nothrow()
  const error = run.stderr.toString().trim()
  if (run.exitCode !== 0 && !quiet) fail(`FTP: ${error}`)
  return { code: run.exitCode, text: run.stdout.toString(), error }
}
let known: { host: string; user: string; password: string } | undefined
/** The keychain entry has the user as account and the server as comment. */
const account = async () => {
  if (known) return known
  const find = $`security find-generic-password -s ${config.keychain}`.quiet().nothrow()
  const entry = (await find).stdout.toString()
  const user = /"acct"<blob>="(.+)"/.exec(entry)?.[1]
  const host = /"icmt"<blob>="(.+)"/.exec(entry)?.[1]
  if (!user || !host)
    return fail('no FTP login in the keychain, see "The login" in docs/release.md')
  const secret = await $`security find-generic-password -s ${config.keychain} -a ${user} -w`
    .quiet()
    .nothrow()
  if (secret.exitCode !== 0) fail('the keychain does not hand out the FTP password')
  return (known = { host, user, password: secret.text().replace(/\n$/, '') })
}
/** `ftp` puts the host in, so that only it needs the login. */
const server = 'ftp://server/'
const remote = (file: string) => server + file.split('/').map(encodeURIComponent).join('/')
const command = (text: string) =>
  ftp([[`quote = ${text}`, `url = ${server}`, 'list-only', 'output = /dev/null']])

/** Read something. `undefined` only if the server says it is not there: a broken connection must not look like that. */
const read = async (option: string) => {
  for (let attempt = 1; ; attempt++) {
    const { code, text, error } = await ftp([[option]], { quiet: true })
    if (code === 0) return text
    // Not found: 78 for a file, 9 for a folder.
    if (code === 78 || code === 9) return undefined
    if (attempt === 5) fail(`FTP: ${error}`)
    await Bun.sleep(3000)
  }
}
const readText = async (file: string) => (await read(`url = ${remote(file)}`))?.trim() ?? ''
/** Names in a folder on the server, with their sizes. */
const list = async (folder: string) => {
  const lines = ((await read(`url = ${remote(folder)}/`)) ?? '').split(/\r?\n/)
  return new Map(
    lines.flatMap((line) => {
      // -rw-r--r--   1 user group   1234 Dec 31 07:00 name
      const [, size, name] =
        /^\S+\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\d+\s+[\d:]+\s(.+)$/.exec(line) ?? []
      return name && !/^\.+$/.test(name) ? [[name, Number(size)] as const] : []
    }),
  )
}
/** Without the files that are there already. Only for names that change with the content. */
const missing = async (files: string[]) => {
  const there = new Map<string, Map<string, number>>()
  for (const folder of new Set(files.map((file) => path.dirname(file))))
    there.set(folder, await list(folder))
  return files.filter(
    (file) =>
      there.get(path.dirname(file))?.get(path.basename(file)) !==
      Bun.file(path.join(site, file)).size,
  )
}

/** Large files go on where they stopped: a slow line may break in between. */
const uploadLarge = async (from: string, to: string) => {
  const { size } = await stat(from)
  const sizeThere = async () => (await list(path.dirname(to))).get(path.basename(to))
  let error = ''
  for (let attempt = 1; attempt <= 20; attempt++) {
    const there = await sizeThere()
    if (there === size) return
    if (there !== undefined && there > size) await command(`DELE ${to}`)
    if (attempt > 1) await Bun.sleep(5000)
    say(
      `${to}: ${Math.round((there ?? 0) / 1e6)} of ${Math.round(size / 1e6)} MB are there ${error}`,
    )
    const resume = there !== undefined && there < size ? ['continue-at = -'] : []
    ;({ error } = await ftp(
      [['ftp-create-dirs', ...resume, `upload-file = ${from}`, `url = ${remote(to)}`]],
      { quiet: true },
    ))
  }
  if ((await sizeThere()) !== size) fail(`${to} does not arrive completely`)
}
/** One connection for all files. The web space sometimes drops one, so it gets a second try. */
const uploadSmall = async (files: string[]) => {
  if (files.length === 0) return
  const transfers = files.map((file) => [
    'ftp-create-dirs',
    `upload-file = ${path.join(site, file)}`,
    `url = ${remote(file)}`,
  ])
  if ((await ftp(transfers, { quiet: true })).code !== 0) await ftp(transfers)
}
const uploadText = async (file: string, text: string) => {
  const temporary = path.join(out, 'text')
  await Bun.write(temporary, `${text}\n`)
  await ftp([[`upload-file = ${temporary}`, `url = ${remote(file)}`]])
}

const RELEASE = /^(\d{4}-\d{2}-\d{2}-[0-9a-f]{8}) ([0-9a-f]{8})$/

const upload = async () => {
  if (await $`git -C ${root} status --porcelain`.text())
    fail('commit first, so that the repository shows what is online')
  const built = Bun.file(path.join(out, 'commit'))
  if (!(await built.exists()) || (await built.text()) !== (await commit()))
    fail('run `build` again: release/site is not from this commit')
  const next = (await Bun.file(path.join(site, 'data/live')).text()).trim()
  const [, folder] = RELEASE.exec(next) ?? fail('run `build` first')
  // Loud, before anything else: wrong login, wrong host, certificate.
  await ftp([[`url = ${server}`, 'list-only']])
  const before = await readText('data/live')
  // Without the right to read, the server says "not found" and this would look like the first release.
  if (before === '' && (await list('data')).has('live'))
    fail('the FTP user may not read: turn on "lesen" for it in the KAS')

  const isFirst = before === ''

  // The preview leaves its own answers in `cache`.
  const files = (await filesIn(site)).filter(
    (file) => !file.startsWith('cache/') || file === 'cache/.htaccess',
  )
  const data = files.filter((file) => file.startsWith(`data/${folder}/`))
  // New content has new names here, so this changes nothing for visitors.
  const added = files.filter((file) => /^(src\/.+\/|public\/assets\/)/.test(file))
  const last = ['data/live', 'public/index.html']
  const replaced = files.filter((file) => ![...data, ...added, ...last].includes(file))

  say(`1 of 5: the data, folder ${folder}. Visitors still see the old one`)
  if (RELEASE.exec(before)?.[1] === folder) say('this data is live already')
  else for (const file of data) await uploadLarge(path.join(site, file), file)
  const program = await missing(added)
  say(`2 of 5: the program, ${program.length} new files`)
  await uploadSmall([...program, ...(isFirst ? replaced : [])])
  await uploadText('data/next', next)
  say('3 of 5: the server reads the new data and compares the checksum')
  const verified = await fetch(`${config.address}/api/verify`)
  if (!verified.ok)
    fail(`the data did not arrive well: ${await verified.text()}. Visitors still see the old data.`)
  say('4 of 5: going live')
  if (RELEASE.test(before) && before !== next) await uploadText('data/previous', before)
  await uploadSmall([...(isFirst ? [] : replaced), ...last])
  await check(config.address)

  say('5 of 5: removing old data, except for the release before')
  const keep = [next, await readText('data/previous')].map((text) => RELEASE.exec(text)?.[1])
  // Without knowing the release before, nothing is safe to remove.
  const old = keep.includes(undefined)
    ? []
    : [...(await list('data')).keys()].filter(
        (name) => RELEASE.test(`${name} 00000000`) && !keep.includes(name),
      )
  for (const name of old) {
    say(`removing data/${name}`)
    for (const file of (await list(`data/${name}`)).keys())
      await command(`DELE data/${name}/${path.basename(file)}`)
    await command(`RMD data/${name}`)
  }
  say(`done: ${config.address}`)
}

/** Data and PHP program of the release before. Twice brings the newer one back. */
const back = async () => {
  const [live, previous] = [await readText('data/live'), await readText('data/previous')]
  if (!RELEASE.test(live) || !RELEASE.test(previous))
    fail('the server knows no release before this one')
  await uploadText('data/live', previous)
  await uploadText('data/previous', live)
  say(`live again: ${previous}`)
  // The files on this computer may be newer, so there is nothing to compare the numbers with.
  await check(config.address, { numbers: false })
}

/** What must be true of the site, asked from outside. */
const check = async (address: string, { numbers = true } = {}) => {
  let failed = 0
  const expect = (what: string, ok: boolean, detail: unknown = '') => {
    console.log(`  ${ok ? '✓' : '✗'} ${what}${ok ? '' : `: ${detail}`}`)
    if (!ok) failed++
  }
  const get = (url: string, options: RequestInit = {}) =>
    fetch(`${address}${url}`, { redirect: 'manual', ...options })

  const page = await get('/')
  const html = await page.text()
  expect('the page answers', page.status === 200 && html.includes('id="root"'), page.status)
  const local = /^http:\/\/127\.0\.0\.1/.test(address)
  if (!local) {
    expect('it only allows its own scripts', !!page.headers.get('content-security-policy'))
    expect(
      'browsers ask for it each time',
      page.headers.get('cache-control') === 'no-cache',
      page.headers.get('cache-control'),
    )
    const plain = await fetch(address.replace('https:', 'http:'), { redirect: 'manual' })
    expect(
      'http leads to https',
      plain.status === 301 && !!plain.headers.get('location')?.startsWith('https:'),
      plain.status,
    )
  }
  const script = /\/assets\/[\w-]+\.js/.exec(html)?.[0] ?? '/assets/none'
  expect('its script is there', (await get(script)).status === 200)
  expect('a link to a view works', (await get('/browse?by=surface')).status === 200)
  for (const hidden of [
    '/.htaccess',
    '/data/live',
    '/src/',
    '/../data/live',
    '/cache/',
    '/api/index.php/../../data/live',
  ]) {
    const answer = await get(hidden)
    const text = await answer.text()
    // Unknown paths get the page. What must not come is the file.
    expect(`${hidden} stays hidden`, answer.status >= 400 || text === html, answer.status)
  }

  const answer = await get('/api/datasets')
  const { datasets = [] } = (await answer.json().catch(() => ({}))) as {
    datasets?: { id: string }[]
  }
  expect(
    'all datasets are there',
    !numbers || config.datasets.every((id) => datasets.some((d) => d.id === id)),
    JSON.stringify(datasets).slice(0, 200),
  )
  const again = await get('/api/datasets', {
    headers: { 'If-None-Match': answer.headers.get('etag') ?? '' },
  })
  expect('an answer that still holds is not sent again', again.status === 304, again.status)
  expect('a mistake is explained', (await get('/api/count?dataset=nope')).status === 404)
  expect(
    'only questions are allowed',
    (await get('/api/datasets', { method: 'POST' })).status === 405,
  )

  // Known answers: the local program and the site must agree.
  const [first] = config.datasets
  const questions = !numbers
    ? []
    : ([
        [['highway=track'], 'surface'],
        [['name~straße'], 'highway'],
        [['building', '!addr:street'], 'roof:shape'],
      ] as const)
  for (const [filters, by] of questions) {
    const params = [
      `dataset=${first}`,
      `key=${encodeURIComponent(by)}`,
      'limit=20',
      ...filters.map((f) => `filter=${encodeURIComponent(f)}`),
    ]
    const start = performance.now()
    const online = await (await get(`/api/breakdown?${params.join('&')}`)).json()
    const ms = Math.round(performance.now() - start)
    const here =
      await $`${root}/target/release/tagfacets query ${`${root}/data/${first}.tagfacets`} --by ${by} --limit 20 -- ${filters}`.json()
    expect(
      `${filters.join(' + ')} by ${by}: same numbers (${ms} ms)`,
      Bun.deepEquals(online, here),
      JSON.stringify(online).slice(0, 200),
    )
  }
  if (failed > 0) fail(`${failed} checks failed`)
}

const [name, argument] = process.argv.slice(2)
const commands: Record<string, () => Promise<void>> = {
  build,
  preview,
  upload,
  check: () => check(argument ?? config.address),
  back,
}
await (commands[name ?? ''] ?? (() => fail(`use one of: ${Object.keys(commands).join(', ')}`)))()
