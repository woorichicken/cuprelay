import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyRun, verifyDeadline } from '../stellar/check-run.mjs'
import proof, { parkProof } from '../stellar/proof.mjs'

import timed from '../stellar/recovery-proof.mjs'

function fixture(proofOverride = proof) {
  const sample = proofOverride
  const { transactions, balanceId } = sample
  const records = Object.fromEntries(
    Object.values(transactions).map(t => [
      t.hash,
      {
        hash: t.hash,
        ledger: t.ledger,
        successful: t.success,
        memo: sample.memo ?? sample.rentalId,
      },
    ]),
  )
  const hash = transactions.settlement.hash
  const operations = [
    { type: 'claim_claimable_balance', balance_id: balanceId, claimant: 'first' },
    { type: 'payment', asset_type: 'native', amount: '10.0000000', to: 'guest' },
    { type: 'payment', asset_type: 'native', amount: '1.0000000', to: 'collector' },
  ].map(row => ({ ...row, transaction_hash: hash, transaction_successful: true }))
  records[hash + '/operations'] = { _embedded: { records: operations } }
  const rejected = operations.map(op => ({
    ...op,
    transaction_hash: transactions.duplicate.hash,
    transaction_successful: false,
  }))
  rejected[0].claimant = 'other'
  rejected[2].to = 'alternate'
  records[transactions.duplicate.hash + '/operations?include_failed=true'] = {
    _embedded: { records: rejected },
  }
  return { read: async key => records[key], records, operations, rejected }
}

test('testnet references, outcomes and the two payments all match', async () => {
  const { read, operations } = fixture()
  assert.equal((await verifyRun(read)).hash, proof.transactions.settlement.hash)
  operations[2].amount = '2.0000000'
  await assert.rejects(verifyRun(read))
})
test('a successful second claim or a different balance cannot be presented as proof', async () => {
  const { read, records, operations } = fixture()
  const duplicate = records[proof.transactions.duplicate.hash]
  duplicate.successful = true
  await assert.rejects(verifyRun(read))
  duplicate.successful = false
  operations[0].balance_id = 'another'
  await assert.rejects(verifyRun(read))
})

test('Park proof matches its exported memo and cannot be substituted for Harbor', async () => {
  const { read, records } = fixture(parkProof)
  const result = await verifyRun(read, 'C')
  assert.equal(result.ledger, parkProof.transactions.settlement.ledger)
  await assert.rejects(verifyRun(read, 'B'))
  await assert.rejects(verifyRun(read, 'D'))
  records[result.hash].memo = parkProof.rentalId
  await assert.rejects(verifyRun(read, 'C'))
})

for (const [bin, sample] of [
  ['B', proof],
  ['C', parkProof],
]) {
  test(bin + ' checks the selected balance, four records and both sets of operations', async () => {
    const { read } = fixture(sample)
    const paths = []
    const result = await verifyRun(key => {
      paths.push(key)
      return read(key)
    }, bin)
    const { deposit, rollback, settlement, duplicate } = sample.transactions
    assert.deepEqual(result, {
      hash: settlement.hash,
      ledger: settlement.ledger,
      balanceId: sample.balanceId,
    })
    assert.deepEqual(
      paths.sort(),
      [
        deposit.hash,
        rollback.hash,
        settlement.hash,
        duplicate.hash,
        settlement.hash + '/operations',
        duplicate.hash + '/operations?include_failed=true',
      ].sort(),
    )
  })

  test(bin + ' rejects missing, mixed or inconsistent operation evidence', async () => {
    for (const change of [
      rows => {
        rows[0].transaction_successful = 'false'
      },
      rows => {
        rows[1].transaction_hash = sample.transactions.duplicate.hash
      },
      rows => {
        delete rows[1].to
      },
      rows => {
        rows[2].to = ' '
      },
      rows => {
        rows[2].to = rows[1].to
      },
      rows => {
        rows[1].asset_type = 'credit_alphanum4'
      },
      rows => {
        rows[1].amount = '1.0000000'
      },
      rows => {
        rows.pop()
      },
    ]) {
      const { read, operations } = fixture(sample)
      change(operations)
      await assert.rejects(verifyRun(read, bin), /Unexpected testnet (payment|claim)/)
    }
  })

  test(bin + ' requires a different claimant to fail on the same balance', async () => {
    for (const change of [
      (rows, paid) => {
        rows[0].claimant = paid[0].claimant
      },
      rows => {
        delete rows[0].claimant
      },
      rows => {
        rows[0].balance_id = bin === 'B' ? parkProof.balanceId : proof.balanceId
      },
      rows => {
        rows[0].transaction_hash = sample.transactions.rollback.hash
      },
      rows => {
        rows[0].transaction_successful = true
      },
      rows => {
        rows[0].type = 'payment'
      },
      rows => {
        rows[1].to = 'another-guest'
      },
      (rows, paid) => {
        rows[2].to = paid[2].to
      },
      rows => {
        rows[2].amount = '2.0000000'
      },
      rows => {
        rows[2].asset_type = 'credit_alphanum4'
      },
      rows => {
        rows.pop()
      },
    ]) {
      const { read, operations, rejected } = fixture(sample)
      change(rejected, operations)
      await assert.rejects(verifyRun(read, bin), /claim|payment/)
    }
  })

  test(bin + ' cannot count a missing network record as a failed claim', async () => {
    const { read, records } = fixture(sample)
    const { duplicate } = sample.transactions
    records[duplicate.hash].ledger = sample.transactions.settlement.ledger
    await assert.rejects(verifyRun(read, bin), /Unexpected network record/)
    await assert.rejects(
      verifyRun(key => {
        if (key === duplicate.hash) throw Error('Testnet unavailable')
        return read(key)
      }, bin),
      /Testnet unavailable/,
    )
  })
}

function deadlineFixture() {
  const { balanceIds, deadline, transactions } = timed
  const records = {}
  const reserve = (source_account, amount) => ({
    type: 'create_claimable_balance',
    asset: 'native',
    amount,
    source_account,
    claimants: ['b', 'c', source_account].map((destination, i) => {
      const before = { abs_before_epoch: String(deadline) }
      return { destination, predicate: i === 2 ? { not: before } : before }
    }),
  })
  const pair = [reserve('guest', '10.0000000'), reserve('loop', '1.0000000')]
  const claim = (claimant, index = 2) => [
    { type: 'claim_claimable_balance', claimant, balance_id: balanceIds[index] },
  ]
  const input = {
    funding: [...pair, ...pair],
    early: claim('guest'),
    late: claim('c'),
    refund: claim('guest'),
    returnFee: claim('loop', 3),
    duplicate: claim('guest'),
  }
  const rows = {}
  for (const [label, ops] of Object.entries(input)) {
    const { hash, success } = transactions[label]
    const time = deadline - Number(label === 'funding' || label === 'early')
    rows[label] = ops.map(op => ({
      ...op,
      created_at: new Date(time * 1000).toISOString(),
      transaction_hash: hash,
      transaction_successful: success,
    }))
    records[hash + '/operations' + (success ? '' : '?include_failed=true')] = {
      _embedded: { records: rows[label] },
    }
  }
  return { rows, read: async k => records[k] }
}

test('a timed refund can start at the exact cutoff and only pays the guest deposit', async () => {
  const { read } = deadlineFixture()
  const result = await verifyDeadline(read)
  assert.equal(result.hash, timed.transactions.refund.hash)
  assert.equal(Date.parse(result.closedAt), timed.deadline * 1000)
})

test('a live check cannot substitute the fee, the guest, the time or a failed claim', async () => {
  for (const change of [
    r => (r.funding[2].amount = '11.0000000'),
    r => (r.funding[3].claimants[2].predicate.not.abs_before_epoch = '1'),
    r => (r.late[0].created_at = r.early[0].created_at),
    r => (r.refund[0].claimant = 'park'),
    r => (r.refund[0].balance_id = r.returnFee[0].balance_id),
    r => (r.refund[0].transaction_successful = false),
    r => (r.duplicate[0].transaction_successful = true),
  ]) {
    const { rows, read } = deadlineFixture()
    change(rows)
    await assert.rejects(verifyDeadline(read))
  }
})

test('the receipt explains both signatures with the matching saved test and no new payment', async () => {
  const { screen } = await import('../screens.mjs')
  const { stores } = await import('../return.mjs')
  const render = state =>
    screen(state, stores[state.bin], { action: () => '', scanner: () => '' }).body
  for (const [bin, conflictBin, cafe, other, sample, alternate] of [
    ['C', 'B', 'Park', 'Harbor', parkProof, proof],
    ['B', 'C', 'Harbor', 'Park', proof, parkProof],
  ]) {
    const state = {
      step: 'receipt',
      bin,
      conflictBin,
      conflicts: 1,
      reviewed: true,
      guest: 10,
      cafe: 1,
      checks: 0,
    }
    const page = render(state)
    assert.ok(page.includes('SEPARATE TEST · STELLAR TESTNET'))
    assert.ok(page.includes('What if Loop approves both claims?'))
    assert.ok(page.includes('Each café needed Loop’s signature.'))
    assert.ok(page.includes('This demo sent no transaction.'))
    assert.ok(page.includes(sample.balanceId))
    assert.ok(!page.includes(alternate.balanceId))
    const { deposit, settlement, duplicate } = sample.transactions
    assert.deepEqual([deposit.success, settlement.success, duplicate.success], [true, true, false])
    for (const row of [deposit, settlement, duplicate]) {
      assert.ok(page.includes('Ledger ' + row.ledger))
      assert.ok(page.includes(row.hash))
    }
    assert.ok(page.includes(cafe + ' + Loop<small>Ledger ' + settlement.ledger))
    assert.ok(page.includes(other + ' + Loop<small>Ledger ' + duplicate.ledger))
    assert.ok(page.includes('Guest 10 · ' + cafe + ' 1 XLM'))
    assert.ok(page.includes('Rejected · 0 XLM'))
    assert.ok(render({ ...state, checks: 1 }).includes(duplicate.hash))
    assert.ok(
      !render({
        ...state,
        step: 'hold',
        holdReason: 'conflict',
        reviewed: false,
        guest: 0,
        cafe: 0,
      }).includes(duplicate.hash),
    )
    assert.ok(!render({ ...state, conflicts: 0 }).includes('claim-story'))
  }
})
