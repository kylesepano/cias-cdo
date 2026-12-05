export const employees = [
  { id: 'maya', name: 'Maya Chen', role: 'Managing Director', desk: 'e1', color: '#765ab5', avatar: 'bob', gender: 'woman' },
  { id: 'jordan', name: 'Jordan Lee', role: 'Executive Assistant', desk: 'e2', color: '#3b8997', avatar: 'short', gender: 'unspecified' },
  { id: 'olivia', name: 'Olivia Park', role: 'Product Designer', desk: 'w1', color: '#d1766b', avatar: 'bun', gender: 'woman' },
  { id: 'liam', name: 'Liam Brooks', role: 'Software Engineer', desk: 'w2', color: '#537bc2', avatar: 'fade', gender: 'man' },
  { id: 'nia', name: 'Nia Okafor', role: 'People Operations', desk: 'w3', color: '#bc792f', avatar: 'curls', gender: 'woman' },
  { id: 'mateo', name: 'Mateo Rivera', role: 'Finance Analyst', desk: 'w5', color: '#40846b', avatar: 'sidepart', gender: 'man' },
  { id: 'ava', name: 'Ava Thompson', role: 'Marketing Lead', desk: 'w6', color: '#ae638b', avatar: 'wave', gender: 'woman' },
  { id: 'ethan', name: 'Ethan Singh', role: 'Operations Manager', desk: 'w7', color: '#686bb0', avatar: 'shaven', gender: 'man' },
  { id: 'sofia', name: 'Sofia Morales', role: 'Account Manager', desk: 'w9', color: '#2e8890', avatar: 'braids', gender: 'woman' },
  { id: 'noah', name: 'Noah Kim', role: 'IT Specialist', desk: 'w11', color: '#687a4b', avatar: 'fringe', gender: 'man' },
]

export const statuses = {
  automatic: 'Follow schedule',
  working: 'Working',
  onBreak: 'On break',
  field: 'Out for office matters',
}

export const day = {
  start: 0, end: 24 * 60, workStart: 8 * 60, workEnd: 17 * 60, lunchStart: 12 * 60, lunchEnd: 13 * 60,
  nightStart: 18 * 60, nightEnd: 7 * 60, minutesPerSecond: .78,
}
export const isLunch = minute => minute >= day.lunchStart && minute < day.lunchEnd
export const isNight = minute => minute >= day.nightStart || minute < day.nightEnd
export const routines = {
  arrivalHours: [8, 7, 6, 8, 7, 8, 8],
  departureMinutes: [0, 22, 0, 65, 118, 0, 38],
  coffee: [{ at: 9 * 60 + 5, stagger: 4.4, variance: 1.5 }, { at: 14 * 60 + 6, stagger: 5, variance: 3 }],
  lunchPrep: { at: day.lunchStart - 90, stagger: 4.2, variance: .6, expiresAt: day.lunchStart - 6 },
  print: [{ at: 9 * 60 + 23, stagger: 6, variance: 2.1 }, { at: 13 * 60 + 10, stagger: 5.8, variance: 3 }],
  chat: [{ at: 10 * 60 + 2, pairStagger: 16, variance: 2 }, { at: 14 * 60 + 34, pairStagger: 19, variance: 2 }],
}

