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

// Separate testnet replay from a completed Park browser receipt.
export const parkProof = {
  "network": "TESTNET",
  "protocol": 30,
  "rentalId": "CR-007-02",
  "transactions": {
    "accounts": {
      "hash": "f0f3ba9389ab9858ca5846ed9f9fb02b557f6a5e3fe6e6547639d52d3e573516",
      "ledger": 6487109,
      "success": true,
      "feeStroops": "500"
    },
    "approval": {
      "hash": "ec0c0f958cf6ca469b467f19040d410174753561f27d71e2764bdc5aee827594",
      "ledger": 6487110,
      "success": true,
      "feeStroops": "200"
    },
    "deposit": {
      "hash": "28285411bfddf71abc91c9c178eed659f335f321b1d2023bbf7c4176222e62a0",
      "ledger": 6487112,
      "success": true,
      "feeStroops": "200"
    },
    "rollback": {
      "hash": "b1b859df5391ba65cb5ee703becf6d114004e402b7db88342620720585bccebe",
      "ledger": 6487114,
      "success": false,
      "feeStroops": "300",
      "expected": "op_no_destination"
    },
    "settlement": {
      "hash": "3ac9dd8a8d815809e0554b5ec9e51ef8202f0461a7eca81ac10dbae9daa43cc9",
      "ledger": 6487116,
      "success": true,
      "feeStroops": "300"
    },
    "duplicate": {
      "hash": "58b93e339da763c5a5d514e30d88c597951edc030e018848d5fd55151ca0f411",
      "ledger": 6487118,
      "success": false,
      "feeStroops": "300",
      "expected": "op_does_not_exist"
    }
  },
  "receipt": {
    "rentalId": "CR-007-02",
    "bin": "C",
    "guest": 10,
    "cafe": 1,
    "ref": "y785z7w"
  },
  "memo": "CR-007-02:Cy785z7w",
  "balanceId": "00000000a98ce92d139b89a3b3571909afd49b0f1cf1a99cdfce76f6ab444fc427339893",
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
      "40.0000000",
      "41.0000000"
    ]
  }
}
