import { useEffect, useState } from 'react'
import { Animated } from 'react-native'
import useReduceMotion from './useReduceMotion'

/** A number that glides to `target` (from `initial` on mount). With reduce motion on it is just `target`. */
export default function useEased(target, duration = 500, initial = 0) {
  const reduceMotion = useReduceMotion()
  const [anim] = useState(() => new Animated.Value(initial))
  const [value, setValue] = useState(initial)
  useEffect(() => {
    if (reduceMotion) {
      anim.setValue(target)
      return undefined
    }
    const id = anim.addListener(step => setValue(step.value))
    // SVG shapes are redrawn from the number, so the native driver cannot run this.
    const run = Animated.timing(anim, { toValue: target, duration, useNativeDriver: false })
    run.start(({ finished }) => { if (finished) setValue(target) })
    return () => { run.stop(); anim.removeListener(id) }
  }, [target, duration, reduceMotion, anim])
  return reduceMotion ? target : value
}
