// Design tokens (docs/redesign/DESIGN.md section 3). Pure data and helpers: no React Native imports.

export const THEME_PREFERENCES = ['system', 'light', 'dark']

export const palettes = {
  light: {
    bg: '#F8F9FD', surface: '#FFFFFF', ink: '#17163B', mute: '#575578',
    primary: '#3D32C8', onPrimary: '#FFFFFF', hero: '#3D32C8', onHero: '#FFFFFF',
    gold: '#FFB52E', onGold: '#17163B', soft: '#ECEBFA', good: '#00695F', alert: '#B8155A', line: '#E3E2F1',
    scrim: 'rgba(0,0,0,0.5)',
    chart: ['#3D32C8', '#C77700', '#B8155A', '#00897B', '#1769AA', '#77748F', '#8E3FB0', '#5B7A00', '#9A5B34'],
  },
  dark: {
    bg: '#121129', surface: '#1B1A38', ink: '#F2F1FF', mute: '#B4B1D8',
    primary: '#B0A8FF', onPrimary: '#17163B', hero: '#2E2784', onHero: '#FFFFFF',
    gold: '#FFC252', onGold: '#17163B', soft: '#26244A', good: '#5EE0CC', alert: '#FF8FBA', line: '#2F2D57',
    scrim: 'rgba(0,0,0,0.6)',
    chart: ['#B0A8FF', '#FFC252', '#FF8FBA', '#5EE0CC', '#7FC4FF', '#8D8AB5', '#D9A0F0', '#BCDB6A', '#DDAA85'],
  },
}

// The money pot holds gold coins on the indigo hero in both themes. potInk edges the amount written over them.
export const coinColors = {
  faces: ['#FFCD42', '#FFDC62', '#FAC02E'], rings: ['#E89E0E', '#F3B01C', '#DE9208'], edges: ['#D68604', '#E0920A', '#C87A02'],
  line: '#BC7400', edgeLine: '#A66200', shine: '#FFF6C4', mark: '#9E5E00',
  potInk: '#3E2882', potShade: '#0A063C', lip: '#D6D1FA', mouth: '#3F30AA',
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 }
export const radius = { sm: 12, md: 16, lg: 20, xl: 28, hero: 40 }
export const fontSize = { caption: 12, body: 14, bodyLarge: 16, title: 20, heading: 28, display: 44, hero: 56 }

// Custom fonts carry their own weight: never add fontWeight next to these on Android.
export const fonts = {
  display: 'Baloo2_700Bold',
  body: 'Figtree_500Medium',
  bold: 'Figtree_700Bold',
}

export const type = {
  caption: { fontFamily: fonts.body, fontSize: fontSize.caption },
  body: { fontFamily: fonts.body, fontSize: fontSize.body },
  bodyBold: { fontFamily: fonts.bold, fontSize: fontSize.body },
  bodyLarge: { fontFamily: fonts.body, fontSize: fontSize.bodyLarge },
  bodyLargeBold: { fontFamily: fonts.bold, fontSize: fontSize.bodyLarge },
  title: { fontFamily: fonts.display, fontSize: fontSize.title },
  heading: { fontFamily: fonts.display, fontSize: fontSize.heading },
  display: { fontFamily: fonts.display, fontSize: fontSize.display },
  hero: { fontFamily: fonts.display, fontSize: fontSize.hero },
}

/** The scheme to draw with, from the saved preference and the phone's current scheme. */
export const resolveScheme = (preference, systemScheme) => {
  if (preference === 'light' || preference === 'dark') return preference
  return systemScheme === 'dark' ? 'dark' : 'light'
}
