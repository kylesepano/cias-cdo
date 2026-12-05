export function samplePose(person, elapsed) {
  const seated = person.seatMix
  const activity = person.lunchSince === null ? person.activity : 'lunch'
  const walking = activity === 'walking'
  const gait = person.stride * 7.8
  const swing = walking ? Math.sin(gait) : 0
  const time = elapsed + person.index * .71
  const breath = Math.sin(time * 3)
  const talking = activity === 'chat'
  const typing = activity === 'typing'
  const drinking = activity === 'coffee'
  const printing = activity === 'print'
  const filling = activity === 'water'
  const heating = activity === 'oven'
  const carryingChair = Boolean(person.carryingChair)
  const sip = drinking ? Math.pow((1 + Math.sin(time * 1.85)) * .5, 1.75) : 0
  return {
    lift: (walking ? Math.abs(Math.sin(gait)) * .06 : breath * .009) - .255 * seated,
    chest: (walking ? -.055 : 0) - (typing ? .13 : .028) * seated,
    look: talking ? Math.sin(time * 1.75) * .22 : walking ? 0 : Math.sin(time * 1.48) * .08,
    nod: typing ? .09 + .04 * Math.sin(time * 3) : filling || heating ? .14 : -.2 * sip,
    legs: [-1, 1].map(side => ({
      hip: (1 - seated) * side * swing * .53 - 1.36 * seated,
      knee: (1 - seated) * Math.max(0, -side * swing) * .50 + seated * 1.5,
    })),
    arms: [-1, 1].map(side => ({
      shoulder: carryingChair ? -.95 : -side * swing * .43 - (typing ? .82 : .25 * seated)
        - (talking ? .32 + Math.sin(time * 5 + side) * .26 : 0)
        - (drinking && side > 0 ? .69 + .61 * sip : 0)
        - (printing && side > 0 ? .91 + .14 * Math.sin(time * 7) : 0)
        - (filling ? side > 0 ? .85 : .56 + .16 * Math.sin(time * 5) : 0)
        - (heating ? .74 + Math.sin(time * 4 + side) * .16 : 0),
      elbow: carryingChair ? -.58 : (typing ? -.52 + .135 * Math.sin(time * 14 + side * 1.6) : -.14)
        - (talking ? .39 + .22 * Math.sin(time * 4.2 + side) : 0)
        - (drinking && side > 0 ? .38 + .68 * sip : 0)
        - (printing && side > 0 ? .28 : 0)
        - (filling || heating ? .37 : 0),
    })),
  }
}
