export interface ColorSystem {
  name: string
  fg: string
  bg: string
  /** In the order of the hardware's color numbers. */
  palette?: string[]
  /** The palette lists all the shades of one hue, then of the next. */
  ramps?: boolean
}

/** A ZX Spectrum Next color, from its 9 bits of RRRGGGBBB. */
export function nextColor(value: number): string {
  return '#' + [6, 3, 0].map(shift => Math.round((value >> shift & 7) * 255 / 7).toString(16).padStart(2, '0')).join('')
}

export const COLOR_SYSTEMS: ColorSystem[] = [
  {
    name: 'Acorn BBC Micro',
    fg: '#ffffff', bg: '#000000',
    palette: [
      '#000000', '#ff0000', '#00ff00', '#ffff00',
      '#0000ff', '#ff00ff', '#00ffff', '#ffffff',
    ],
  },
  {
    name: 'Amstrad CPC',
    fg: '#ffff00', bg: '#000080',
    palette: [
      '#000000', '#000080', '#0000ff', '#800000',
      '#800080', '#8000ff', '#ff0000', '#ff0080',
      '#ff00ff', '#008000', '#008080', '#0080ff',
      '#808000', '#808080', '#8080ff', '#ff8000',
      '#ff8080', '#ff80ff', '#00ff00', '#00ff80',
      '#00ffff', '#80ff00', '#80ff80', '#80ffff',
      '#ffff00', '#ffff80', '#ffffff',
    ],
  },
  {
    name: 'Apple II',
    fg: '#33ff33', bg: '#000000',
    palette: [
      '#000000', '#dd0033', '#000099', '#dd22dd',
      '#007722', '#555555', '#2222ff', '#6699ff',
      '#885500', '#ff6600', '#aaaaaa', '#ff9988',
      '#11dd00', '#ffff00', '#44ff99', '#ffffff',
    ],
  },
  {
    name: 'Atari 8-bit', ramps: true,
    fg: '#bda2e3', bg: '#0a0097',
    palette: [
      '#000000', '#111111', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777', '#888888', '#999999', '#aaaaaa', '#bbbbbb', '#cccccc', '#dddddd', '#eeeeee', '#ffffff',
      '#091900', '#192806', '#29370d', '#3a4714', '#4a561b', '#5a6522', '#6b7529', '#7b8430', '#8c9336', '#9ca33d', '#acb244', '#bdc14b', '#cdd152', '#dee059', '#eeef60', '#ffff67',
      '#300000', '#3d1108', '#4b2211', '#593319', '#674422', '#75552a', '#826633', '#90773b', '#9e8844', '#ac994c', '#baaa55', '#c7bb5d', '#d5cc66', '#e3dd6e', '#f1ee77', '#ffff80',
      '#4b0000', '#570f0c', '#631e18', '#6f2e24', '#7a3d30', '#874d3c', '#935c49', '#9f6b55', '#ab7b61', '#b68a6d', '#c39a79', '#cfa986', '#dbb892', '#e6c89e', '#f3d7aa', '#ffe7b7',
      '#550000', '#600e10', '#6b1c21', '#772a32', '#823843', '#8d4654', '#995465', '#a46276', '#af7187', '#bb7f98', '#c68da9', '#d19bba', '#dda9cb', '#e8b7dc', '#f3c5ed', '#ffd4fe',
      '#4c0047', '#570d53', '#631b5f', '#6f286b', '#7b3678', '#874384', '#935190', '#9f5e9c', '#ab6ca9', '#b779b5', '#c387c1', '#cf94cd', '#dba2da', '#e7afe6', '#f3bdf2', '#ffcbff',
      '#30007e', '#3b0b85', '#49198d', '#572796', '#65349f', '#7242a7', '#8050b0', '#8e5db8', '#9c6bc1', '#a979c9', '#b786d2', '#c594db', '#d3a2e3', '#e0afec', '#eebdf4', '#fccbfd',
      '#0a0097', '#1a0e9d', '#2a1da4', '#3b2cab', '#4b3ab2', '#5b49b9', '#6c58c0', '#7c67c7', '#8c75ce', '#9c84d5', '#ad93dc', '#bda2e3', '#ceb0ea', '#debff1', '#eecef8', '#ffddff',
      '#00008e', '#0c0d94', '#1b1e9c', '#2a2ea3', '#393eab', '#484eb2', '#575eba', '#666ec1', '#747ec9', '#838fd0', '#929fd8', '#a1afdf', '#b0bfe6', '#bfcfee', '#cedff5', '#ddeffd',
      '#000e64', '#0c1e6e', '#192e78', '#263e83', '#324e8d', '#3f5e97', '#4c6ea2', '#587eac', '#658eb6', '#729ec1', '#7eaecb', '#8bbed5', '#98cee0', '#a4deea', '#b1eef4', '#beffff',
      '#002422', '#09302e', '#153f3d', '#204d4c', '#2c5c5a', '#376a69', '#427978', '#4e8786', '#599695', '#65a4a4', '#70b3b2', '#7cc1c1', '#87d0d0', '#92dfde', '#9eeded', '#a9fcfc',
      '#003200', '#0b3f0e', '#164d1c', '#225b2b', '#2d6839', '#397648', '#448456', '#509164', '#5b9f73', '#67ad81', '#72ba90', '#7ec89e', '#89d6ac', '#95e3bb', '#a0f1c9', '#acffd8',
      '#003400', '#0c410a', '#194f14', '#265c1e', '#336a28', '#407732', '#4c853c', '#599246', '#66a050', '#73ad5a', '#80bb64', '#8cc86e', '#99d678', '#a6e382', '#b3f18c', '#c0ff97',
      '#002a00', '#0f3807', '#1e460e', '#2d5416', '#3c621d', '#4b7124', '#5a7f2c', '#698d33', '#799b3b', '#88a942', '#97b849', '#a6c651', '#b5d458', '#c4e260', '#d3f067', '#e3ff6f',
      '#0d1700', '#1d2606', '#2d350d', '#3d4514', '#4d541b', '#5d6422', '#6d7329', '#7d8330', '#8e9237', '#9ea23e', '#aeb145', '#bec14c', '#ced053', '#dee05a', '#eeef61', '#ffff68',
      '#330000', '#401008', '#4e2111', '#5b321a', '#694323', '#77542c', '#846535', '#92763e', '#9f8646', '#ad974f', '#bba858', '#c8b961', '#d6ca6a', '#e3db73', '#f1ec7c', '#fffd85',
    ],
  },
  {
    name: 'Commodore 64',
    fg: '#7b71d5', bg: '#3a34a2',
    palette: [
      '#000000', '#ffffff', '#880000', '#aaffee',
      '#cc44cc', '#00cc55', '#0000aa', '#eeee77',
      '#dd8855', '#664400', '#ff7777', '#333333',
      '#777777', '#aaff66', '#0088ff', '#bbbbbb',
    ],
  },
  {
    name: 'Commodore Plus/4', ramps: true,
    fg: '#ffffff', bg: '#000000',
    palette: [
      '#000000', '#202020', '#404040', '#606060', '#808080', '#9f9f9f', '#bfbfbf', '#dfdfdf',
      '#ffffff', '#5d0800', '#7d2819', '#9c4839', '#bc6859', '#dc8879', '#fca899', '#ffc8b9',
      '#ffe8d9', '#003746', '#035766', '#237786', '#4397a6', '#63b7c6', '#82d7e6', '#a2f7ff',
      '#c2ffff', '#5d006d', '#7d128d', '#9c32ac', '#bc52cc', '#dc71ec', '#fc91ff', '#ffb1ff',
      '#ffd1ff', '#004e00', '#036e00', '#238e13', '#43ad33', '#63cd53', '#82ed72', '#a2ff92',
      '#c2ffb2', '#20116d', '#40318d', '#6051ac', '#8071cc', '#9f90ec', '#bfb0ff', '#dfd0ff',
      '#fff0ff', '#202f00', '#404f00', '#606f13', '#808e33', '#9fae53', '#bfce72', '#dfee92',
      '#ffffb2', '#004600', '#036619', '#238639', '#43a659', '#63c679', '#82e699', '#a2ffb9',
      '#c2ffd9', '#5d1000', '#7d3000', '#9c5013', '#bc6f33', '#dc8f53', '#fcaf72', '#ffcf92',
      '#ffefb2', '#3e1f00', '#5e3f00', '#7e5f13', '#9e7f33', '#be9f53', '#debf72', '#fedf92',
      '#fffeb2', '#013e00', '#215e00', '#417e13', '#619e33', '#81be53', '#a1de72', '#c1fe92',
      '#e1ffb2', '#5d0120', '#7d2140', '#9c4160', '#bc6180', '#dc809f', '#fca0bf', '#ffc0df',
      '#ffe0ff', '#003f20', '#035f40', '#237f60', '#439e80', '#63be9f', '#82debf', '#a2fedf',
      '#00306d', '#03508d', '#2370ac', '#4390cc', '#63afec', '#82cfff', '#a2efff',
      '#3e016d', '#5e218d', '#7e41ac', '#9e61cc', '#be81ec', '#dea1ff', '#fec1ff', '#ffe1ff',
    ],
  },
  {
    name: 'Commodore VIC-20',
    fg: '#ffffff', bg: '#000000',
    palette: [
      '#000000', '#4a4a4a', '#7b7b7b', '#b2b2b2',
      '#ffffff', '#813338', '#c46c71', '#553800',
      '#8e5029', '#edf171', '#a9ff9f', '#56ac4d',
      '#75cec8', '#706deb', '#2e2c9b', '#8e3c97',
    ],
  },
  {
    name: 'MSX (TMS9918)',
    fg: '#ffffff', bg: '#3a34a2',
    palette: [
      '#000000', '#000000', '#3eb849', '#74d07d',
      '#5955e0', '#8076f1', '#b95e51', '#65dbef',
      '#db6559', '#ff897d', '#ccc35e', '#ded087',
      '#3aa241', '#b766b5', '#cccccc', '#ffffff',
    ],
  },
  {
    name: 'Nintendo NES', ramps: true,
    fg: '#fcfcfc', bg: '#000000',
    palette: [
      '#000000', '#fcfcfc', '#f8f8f8', '#bcbcbc', '#7c7c7c', '#a4e4fc', '#3cbcfc', '#0078f8',
      '#0000fc', '#b8b8f8', '#6888fc', '#0058f8', '#0000bc', '#d8b8f8', '#9878f8', '#6844fc',
      '#4428bc', '#f8b8f8', '#f878f8', '#d800cc', '#940084', '#f8a4c0', '#f85898', '#e40058',
      '#a80020', '#f0d0b0', '#f87858', '#f83800', '#a81000', '#fce0a8', '#fca044', '#e45c10',
      '#881400', '#f8d878', '#f8b800', '#ac7c00', '#503000', '#d8f878', '#b8f818', '#00b800',
      '#007800', '#b8f8b8', '#58d854', '#00a800', '#006800', '#b8f8d8', '#58f898', '#00a844',
      '#005800', '#00fcfc', '#00e8d8', '#008888', '#004058', '#f8d8f8', '#787878',
    ],
  },
  {
    name: 'SEGA Master System',
    fg: '#ffffff', bg: '#000000',
    palette: [
      '#000000', '#550000', '#aa0000', '#ff0000', '#005500', '#555500', '#aa5500', '#ff5500',
      '#00aa00', '#55aa00', '#aaaa00', '#ffaa00', '#00ff00', '#55ff00', '#aaff00', '#ffff00',
      '#000055', '#550055', '#aa0055', '#ff0055', '#005555', '#555555', '#aa5555', '#ff5555',
      '#00aa55', '#55aa55', '#aaaa55', '#ffaa55', '#00ff55', '#55ff55', '#aaff55', '#ffff55',
      '#0000aa', '#5500aa', '#aa00aa', '#ff00aa', '#0055aa', '#5555aa', '#aa55aa', '#ff55aa',
      '#00aaaa', '#55aaaa', '#aaaaaa', '#ffaaaa', '#00ffaa', '#55ffaa', '#aaffaa', '#ffffaa',
      '#0000ff', '#5500ff', '#aa00ff', '#ff00ff', '#0055ff', '#5555ff', '#aa55ff', '#ff55ff',
      '#00aaff', '#55aaff', '#aaaaff', '#ffaaff', '#00ffff', '#55ffff', '#aaffff', '#ffffff',
    ],
  },
  {
    name: 'SAM Coup\u00e9',
    fg: '#ffffff', bg: '#000000',
    palette: (() => {
      const norm = [0, 73, 146, 255]
      const colors: string[] = []
      for (const bright of [0, 36]) {
        for (let r = 0; r < 4; r++) {
          for (let g = 0; g < 4; g++) {
            for (let b = 0; b < 4; b++) {
              const rv = Math.min(255, norm[r] + bright)
              const gv = Math.min(255, norm[g] + bright)
              const bv = Math.min(255, norm[b] + bright)
              colors.push(`#${rv.toString(16).padStart(2, '0')}${gv.toString(16).padStart(2, '0')}${bv.toString(16).padStart(2, '0')}`)
            }
          }
        }
      }
      return colors
    })(),
  },
  {
    name: 'Sinclair QL',
    fg: '#00ff00', bg: '#000000',
    palette: [
      '#000000', '#ff0000', '#00ff00', '#ffff00',
      '#0000ff', '#ff00ff', '#00ffff', '#ffffff',
    ],
  },
  {
    name: 'Sinclair ZX Spectrum',
    fg: '#000000', bg: '#ffffff',
    palette: [
      '#000000', '#0000c0', '#c00000', '#c000c0',
      '#00c000', '#00c0c0', '#c0c000', '#c0c0c0',
      '#000000', '#0000ff', '#ff0000', '#ff00ff',
      '#00ff00', '#00ffff', '#ffff00', '#ffffff',
    ],
  },
  {
    // GIME 64-colour RGB palette: index bits are R1 G1 B1 R0 G0 B0, two bits
    // (four levels) per gun.
    name: 'Tandy CoCo 3',
    fg: '#ffffff', bg: '#000000',
    palette: Array.from({ length: 64 }, (_, i) => {
      const level = (hi: number, lo: number) => (((i >> hi) & 1) << 1 | ((i >> lo) & 1)) * 0x55
      return '#' + [level(5, 2), level(4, 1), level(3, 0)].map(v => v.toString(16).padStart(2, '0')).join('')
    }),
  },
  {
    name: 'Custom',
    fg: '#000000', bg: '#ffffff',
  },
]
