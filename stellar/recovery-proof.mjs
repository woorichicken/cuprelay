export default {
  "network": "TESTNET",
  "protocol": 30,
  "memo": "CR-007-DEADLINE",
  "transactions": {
    "accounts": {
      "hash": "f34650daa39a21cb753041ad31e519bbdb90e4f80f763309e63eb70f0fb3b8a0",
      "ledger": 6501411,
      "success": true,
      "feeStroops": "600"
    },
    "approval": {
      "hash": "0317f3a82b4f97ad389eef83ab19dff7d38d8abf6c34357f9def3e775c25fc9d",
      "ledger": 6501412,
      "success": true,
      "feeStroops": "200"
    },
    "funding": {
      "hash": "68b45450ed05bb5a4f8b90f29bce71be6678a0b29151a9fb2d788ac24c04f3a7",
      "ledger": 6501414,
      "success": true,
      "feeStroops": "400"
    },
    "settlement": {
      "hash": "839e6ab967a70cd369c689b571e7794418714c549db2bef02bff574f4b3620d6",
      "ledger": 6501416,
      "success": true,
      "feeStroops": "400"
    },
    "early": {
      "hash": "2bb97c8b5ea567b5ab351542f1edbf8fa0ee41ff8e180cd2fd75185a1dec6937",
      "ledger": 6501417,
      "success": false,
      "feeStroops": "100",
      "expected": "op_cannot_claim"
    },
    "late": {
      "hash": "3c9c540f2e590928f1bf91a2686bb502c0146c713e6a430c272654ff7feba116",
      "ledger": 6501434,
      "success": false,
      "feeStroops": "100",
      "expected": "op_cannot_claim"
    },
    "refund": {
      "hash": "b542d27aab224b664a3bf4bcf41a4bbfd3bb1c3d9aeea63b02c983dcbce7c3c6",
      "ledger": 6501435,
      "success": true,
      "feeStroops": "100"
    },
    "returnFee": {
      "hash": "16e1e10ed94aea339b322d048e75e8f9fa5d690d2dd8ee85a829d178791a4243",
      "ledger": 6501437,
      "success": true,
      "feeStroops": "100"
    },
    "duplicate": {
      "hash": "2f8b5d283f8f393dd64284ff52152a87965fb93f0d8e8322a80b94c976da028f",
      "ledger": 6501439,
      "success": false,
      "feeStroops": "100",
      "expected": "op_does_not_exist"
    },
    "alreadyPaid": {
      "hash": "c185e658ab0cc609453997c6f252295b026fa07209a48d3d1ea634cb0c67e40b",
      "ledger": 6501441,
      "success": false,
      "feeStroops": "100",
      "expected": "op_does_not_exist"
    }
  },
  "deadline": 1798530821,
  "balanceIds": [
    "0000000029dbd6720cafead12269a45bb984441b6f627a81da54ac6a551f1b6dd4d2dd11",
    "00000000d5f4d8d52d17a2b1464bd5409d68278d8c940be2e5ecec4a8d616e68b741091d",
    "000000006cfef4b7cdf8818f91aefc304150e1649e8c9777567ffda1b2a2aa32de616508",
    "000000000b6eb350022c8fbc82e17c364634ac9902d826e930356cbcf0f0141e78af1e20"
  ]
}
