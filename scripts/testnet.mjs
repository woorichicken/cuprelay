import { readFile, writeFile } from 'node:fs/promises'
import published from '../stellar/proof.mjs'
import { run, verify } from '../stellar/testnet.mjs'

const mode = process.argv[2]
if (mode === '--new-testnet-run' && process.argv.length === 3) {
  console.log('Testnet only. Using a single Friendbot grant and fresh disposable identities.')
  const proof = await run()
  const file = 'cuprelay-' + proof.transactions.settlement.hash.slice(0,12) + '.testnet.json'
  await writeFile(file, JSON.stringify(proof,null,2)+'\n', { flag:'wx' })
  console.log('Public receipt saved to', file)
  await verify(proof)
} else if (mode === '--verify' && process.argv.length <= 4) {
  await verify(process.argv[3] ? JSON.parse(await readFile(process.argv[3],'utf8')) : published)
} else {
  console.error('Use npm run testnet:verify or npm run testnet:run. Testnet only.')
  process.exitCode = 2
}
