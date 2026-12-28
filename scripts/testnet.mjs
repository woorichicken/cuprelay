import { readFile, writeFile, stat } from 'node:fs/promises'
import published, { parkProof } from '../stellar/proof.mjs'
import { run, verify } from '../stellar/testnet.mjs'

const mode = process.argv[2]
if (mode === '--new-testnet-run' && process.argv.length <= 4) {
  let input
  const path = process.argv[3]
  if (path !== undefined) {
    const file = await stat(path)
    if (!file.isFile() || file.size > 1024) throw Error('Expected a small CupRelay return file')
    input = JSON.parse(await readFile(path,'utf8'))
  }
  console.log('Testnet only. Using a single Friendbot grant and fresh disposable identities.')
  const proof = await run(input)
  const file = 'cuprelay-' + proof.transactions.settlement.hash.slice(0,12) + '.testnet.json'
  await writeFile(file, JSON.stringify(proof,null,2)+'\n', { flag:'wx' })
  console.log('Public receipt saved to', file)
  await verify(proof)
} else if (mode === '--verify' && process.argv.length <= 4) {
  const path = process.argv[3]
  if (path === '--park') await verify(parkProof)
  else await verify(path ? JSON.parse(await readFile(path,'utf8')) : published)
} else {
  console.error('Use npm run testnet:verify or npm run testnet:run. Testnet only.')
  process.exitCode = 2
}
