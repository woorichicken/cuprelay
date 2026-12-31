// The sample rental in one place: the cup, the cafés that accept it and the amounts.
export const cup = { code: 'CUP-07', number: '07' }
export const lender = 'Loop'

export const stores = {
  B: {
    name: 'Harbor Coffee',
    code: 'HARBOR-B',
    distance: 120,
    address: 'Outside · right of the door',
    coords: [40.705, -74.01],
  },
  C: {
    name: 'Park Coffee',
    code: 'PARK-C',
    distance: 350,
    address: 'Outside · by the park gate',
    coords: [40.707, -74.009],
  },
}

export const deposit = 10
export const pickupFee = 1
export const reserved = deposit + pickupFee
export const deadlineDays = 14

export const shortName = store => store.name.split(' ')[0]
export const otherBin = bin => Object.keys(stores).find(id => id !== bin)
