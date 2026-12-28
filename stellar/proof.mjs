// Public Stellar testnet records. No account keys or signatures are stored here.
export default {
  "network": "TESTNET",
  "protocol": 30,
  "rentalId": "CR-007-01",
  "transactions": {
    "accounts": {
      "hash": "42bbcf30e37fab7192b052a9905b1db5b79d38342965a0be4bc8faebe8bff8d2",
      "ledger": 6485177,
      "success": true,
      "feeStroops": "500"
    },
    "approval": {
      "hash": "e3437c0347e930e05fb40f5a66b250ac98cc9c5c47b270b3e9765946850111ca",
      "ledger": 6485178,
      "success": true,
      "feeStroops": "200"
    },
    "deposit": {
      "hash": "33253d9a9dec119441391258ead4a3b54847d80ae0d818ee7b9f0d074cc97dc1",
      "ledger": 6485180,
      "success": true,
      "feeStroops": "200"
    },
    "rollback": {
      "hash": "526c3a51892dff89a1be14a7f24c37885c7a62e96eb163f0da59a99e2bde9c9e",
      "ledger": 6485182,
      "success": false,
      "feeStroops": "300",
      "expected": "op_no_destination"
    },
    "settlement": {
      "hash": "e8976b9be7480e9e4dd81da67bd0cbf1063ac19354ed7a7197f2b91629d64fc1",
      "ledger": 6485184,
      "success": true,
      "feeStroops": "300"
    },
    "duplicate": {
      "hash": "5c4490b8ea6c1ca8d12dfbd2156402f8e7e6cee38624e493f3d462bf54823d88",
      "ledger": 6485186,
      "success": false,
      "feeStroops": "300",
      "expected": "op_does_not_exist"
    }
  },
  "balanceId": "0000000027819330f2a73e03362c341ef44e0b66ab75fff45fbf89a332b6387096c4c906",
  "balances": {
    "roles": [
      "guest",
      "Harbor",
      "Park"
    ],
    "before": [
      "30.0000000",
      "40.0000000",
      "40.0000000"
    ],
    "after": [
      "40.0000000",
      "41.0000000",
      "40.0000000"
    ]
  }
}
