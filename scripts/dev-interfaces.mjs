import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import process from 'node:process'

const roles = [
  ['Responsable', 3000],
  ['Agent', 3001],
  ['Parent', 3002],
  ['Élève', 3003],
]
const options = process.argv.slice(2)
if (options.includes('--help')) {
  console.log('Usage : npm run dev:all [-- --lan] [--count N]')
  console.log('Lance dix interfaces indépendantes par défaut (jusqu’à vingt-quatre avec --count).')
  process.exit(0)
}

const lan = options.includes('--lan')
let count = 10
const countIndex = options.indexOf('--count')
if (countIndex !== -1) {
  count = Number(options[countIndex + 1])
  if (!Number.isInteger(count) || count < 4 || count > 24) {
    console.error('--count doit être un entier entre 4 et 24.')
    process.exit(2)
  }
}
const unknown = options.filter((option, index) =>
  option !== '--lan' && option !== '--count' && !(countIndex !== -1 && index === countIndex + 1),
)
if (unknown.length) {
  console.error(`Option inconnue : ${unknown.join(', ')}`)
  console.error('Usage : npm run dev:all [-- --lan] [--count N]')
  process.exit(2)
}

const interfaces = [...roles]
for (let port = 3004; interfaces.length < count; port += 1) {
  interfaces.push([`Test ${String(interfaces.length + 1).padStart(2, '0')}`, port])
}

console.log(lan ? `${count} interfaces accessibles sur le réseau local :` : `${count} interfaces locales :`)
for (const [name, port] of interfaces) {
  console.log(`  ${name.padEnd(12)} http://${lan ? '<IP-ORDINATEUR>' : '127.0.0.1'}:${port}`)
}
if (lan) console.log('Remplacez <IP-ORDINATEUR> par l’adresse IPv4 du Wi-Fi de cet ordinateur.')
console.log('Chaque port garde sa propre session navigateur. Ctrl+C arrête les serveurs lancés ici.')

const root = process.cwd()
const viteBin = resolve(root, 'node_modules/vite/bin/vite.js')
const webDirectory = resolve(root, 'apps/web')
const children = []
let stopping = false

function stop(signal = 'SIGTERM') {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill(signal)
  }
}

for (const [name, port] of interfaces) {
  const args = ['--port', String(port)]
  if (lan) args.push('--host', '0.0.0.0')
  const pwaEnabled = port === 3001 || port === 3003
  const child = spawn(process.execPath, [viteBin, ...args], {
    cwd: webDirectory,
    stdio: 'inherit',
    env: { ...process.env, VITE_PASSAGE_PWA_DEV: pwaEnabled ? '1' : '0' },
  })
  children.push(child)
  child.on('error', error => {
    console.error(`${name} : impossible de démarrer Vite (${error.message})`)
    process.exitCode = 1
    stop()
  })
  child.on('exit', (code, signal) => {
    if (!stopping && code !== 0) {
      console.error(`${name} n’a pas démarré (code ${code ?? signal ?? 'inconnu'}). Les autres interfaces restent actives.`)
      if (children.every(instance => instance.exitCode !== null)) process.exitCode = code ?? 1
    }
  })
}

process.on('SIGINT', () => stop('SIGINT'))
process.on('SIGTERM', () => stop('SIGTERM'))
