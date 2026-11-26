// Font files ship inside the app bundle (npm packages); nothing is fetched from a font service.
import { useFonts } from 'expo-font'
import { Baloo2_700Bold } from '@expo-google-fonts/baloo-2/700Bold'
import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium'
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold'

/** True once the fonts are ready, or have failed (the app then uses the system font). */
export default function useAppFonts() {
  const [loaded, error] = useFonts({ Baloo2_700Bold, Figtree_500Medium, Figtree_700Bold })
  return loaded || !!error
}
