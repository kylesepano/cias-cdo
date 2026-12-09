const hairShapes = {
  straight: ['M15 29C14 7 50 7 49 29L51 59H13Z', 'M14 37V27C13 8 48 7 50 27V39C44 33 46 22 32 17C20 20 21 31 14 37Z'],
  waves: ['M14 27C14 4 46 5 49 26S53 46 57 54C52 61 42 61 35 57L9 57C15 46 10 42 14 27Z', 'M13 40C10 18 16 8 33 8C46 8 51 18 49 34C44 30 45 20 37 16C28 30 18 22 13 40Z'],
  swept: ['M14 28C15 7 47 6 49 28L49 42C49 48 37 55 12 56C14 42 9 41 14 28Z', 'M14 35C9 15 23 7 35 9C46 9 50 19 49 34C44 25 38 23 35 17C29 23 18 24 14 35Z'],
  brushed: ['M15 26C15 8 47 9 49 26L49 54H14Z', 'M15 34C11 16 19 9 33 9C45 9 51 17 48 32C43 23 45 18 34 16C23 18 20 22 15 34Z'],
  updo: ['M17 24C15 9 45 6 48 23C51 27 51 34 49 38L52 40L47 39L45 34H18L16 40L11 40L15 37C12 33 14 27 17 24Z', 'M15 35C13 28 14 15 23 11C30 7 34 8 36 10C46 9 51 20 49 35C46 27 45 20 38 16C31 15 21 21 17 31L17 36Z'],
  shoulder: ['M14 30C14 8 48 8 50 30L52 51C45 54 20 53 11 50Z', 'M14 37V29C14 14 24 11 34 11C45 11 50 19 50 31L48 38C44 36 46 22 34 17C24 19 19 26 14 37Z'],
  curtain: ['M14 30C14 8 47 5 50 28L54 60H12Z', 'M13 40C12 24 13 11 27 9C31 8 33 9 34 10C46 6 51 19 50 37C45 31 40 27 34 17C29 27 19 27 13 40Z'],
  crop: ['', 'M15 31L15 24C17 16 24 13 32 13C42 13 47 17 49 26L49 31L45 23C41 18 24 17 20 23Z'],
  parted: ['', 'M15 32C11 23 16 12 24 11C37 4 51 13 49 29L46 32C46 19 41 20 37 15C28 23 20 22 18 32Z'],
  quiff: ['', 'M15 31C10 23 14 17 12 15L18 15L17 10L23 12L26 5L31 10L35 6L40 10C50 8 53 20 48 31L44 22C35 22 29 16 20 23Z'],
  curly: ['', 'M14 33C11 31 11 28 12 25C9 22 11 17 15 17C14 13 18 10 22 11C23 6 29 6 32 9C35 5 40 8 41 10C47 9 51 14 49 18C54 20 53 26 49 29L46 32C44 25 43 23 39 22C36 25 32 23 31 21C28 24 24 24 21 22C19 25 18 29 14 33Z'],
}

export function StaffPortrait({ preset, person, large }) {
  const { skin, hair, face, style, frames, facialHair, band, jewelry, smile, lips = '#8b5048' } = preset
  const [back, fringe] = hairShapes[style]
  const frameColor = frames === 'wire' ? '#746760' : '#463b3a'
  return <svg className={'portrait portrait-' + person.avatar + (large ? ' portrait-large' : '')}
    style={{ '--shirt': person.color }} viewBox="0 0 64 64" aria-hidden="true">
    {back && <path fill={hair} d={back} />}
    <path fill={person.color} d="M4 64C6 55 15 51 29 48H35C49 51 58 55 60 64Z" />
    <path fill={skin} d="M26 43H38L39 51C38 56 26 56 25 51Z" />
    <path fill="none" stroke="#fff" strokeOpacity=".5" d="M18 53L23 62M46 53L41 62" />
    <g transform={`translate(32 33) scale(${face.join(' ')}) translate(-32 -33)`}>
      <path fill={skin} d="M17 30C11 27 12 38 17 39L19 34M47 30C53 27 52 38 47 39L45 34" />
      <path fill={skin} d="M16 29C16 10 48 10 48 29L46 40C44 47 38 51 32 51S20 47 18 40Z" />
      <path fill="none" stroke={hair} strokeWidth="1.25" strokeLinecap="round" d="M20 28Q24 26 28 28M36 28Q40 26 44 28" />
      <path fill="#fff5e9" d="M20 32Q24 28 29 32Q24 35 20 32M35 32Q40 28 44 32Q40 35 35 32" />
      <circle cx="24.6" cy="31.7" r="1.65" fill="#362822" /><circle cx="39.4" cy="31.7" r="1.65" fill="#362822" />
      <path fill="none" stroke="#6a3f34" strokeOpacity=".45" strokeWidth=".85" d="M33 32L34 37Q32 39 30 37" />
      <path fill={lips} d={smile ? 'M25 41Q32 43 39 41Q33 48 25 41' : 'M26 42Q32 39 38 42Q32 45 26 42'} />
      {smile && <path fill="#fff5e7" d="M28 42.5Q32 43 36 42.5Q32 45 28 42.5" />}
      {facialHair && <path fill={facialHair} d="M25 42Q26 37 32 39Q38 37 39 42L32 40Z M28 46L32 47L36 46Q34 50 32 50Q30 50 28 46Z" />}
      {frames && <g fill="none" stroke={frameColor} strokeWidth={frames === 'wire' ? '1' : '1.45'}>
        <rect x="17.5" y="28" width="12.5" height="9" rx={frames === 'round' ? 4.4 : 2.1} />
        <rect x="34" y="28" width="12.5" height="9" rx={frames === 'round' ? 4.4 : 2.1} />
        <path d="M30 32Q32 30 34 32M17.5 31H15M46.5 31H49" />
      </g>}
    </g>
    <path fill={hair} d={fringe} />
    {band && <path fill="none" stroke="#fff0d8" strokeWidth="2.5" strokeLinecap="round" strokeDasharray=".5 3" d="M16 24C21 8 44 8 48 24" />}
    {jewelry === 'hoops' && <g fill="none" stroke="#eec779" strokeWidth="1.6"><ellipse cx="16" cy="40" rx="2.2" ry="3.5" /><ellipse cx="48" cy="40" rx="2.2" ry="3.5" /></g>}
    {jewelry === 'studs' && <g fill="#fff0d8"><circle cx="16" cy="39" r="1.7" /><circle cx="48" cy="39" r="1.7" /></g>}
    {jewelry === 'pearls' && <path fill="none" stroke="#fff0d8" strokeWidth="2" strokeLinecap="round" strokeDasharray=".3 2.7" d="M23 51Q32 63 41 51" />}
  </svg>
}
