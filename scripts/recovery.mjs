import { readFile, writeFile } from 'node:fs/promises'
import published from '../stellar/recovery-proof.mjs'
import { runRecovery } from '../stellar/recovery.mjs'
import { verifyRecovery } from '../stellar/verify-recovery.mjs'
import { networkInfo, read } from '../stellar/testnet.mjs'

const [mode, arg, ...rest] = process.argv.slice(2)
const load = async file => JSON.parse(await readFile(file, 'utf8'))
let proof = published
let records
if (mode === '--new-testnet-run' && !arg && !rest.length) {
  console.log('Stellar testnet only. Keep this process running through the deadline.')
  proof = await runRecovery()
  const path = 'recovery-' + proof.transactions.refund.hash.slice(0, 12) + '.testnet.json'
  await writeFile(path, JSON.stringify(proof, null, 2) + '\n', { flag: 'wx' })
  console.log('Public references saved to', path)
} else if (mode === '--verify' && !rest.length) {
  if (arg === '--offline')
    records = await load(new URL('../stellar/recovery-recorded.json', import.meta.url))
  else if (arg) proof = await load(arg)
} else throw Error('Use npm run recovery:verify [-- --offline] or npm run recovery:run')
if (arg !== '--offline') await networkInfo()
await verifyRecovery(proof, async hash => {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw Error('Invalid transaction reference')
  return arg === '--offline' ? records[hash] : read('/transactions/' + hash)
})
console.log(
  records
    ? 'Saved records only. Offline checks cannot prove ledger inclusion.'
    : 'Live Stellar testnet records matched.',
)
console.log(
  'Two rentals. Early guest and late café claims rejected. Guest +10, unused fee +1 to Loop. Neither rental paid twice.',
)
console.log('Refund transaction', proof.transactions.refund.hash)
