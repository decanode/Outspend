// Guards a startup crash seen in 1.6.0: expo-linear-gradient was removed as "unused" because no file of ours
// imports it, but react-native-gifted-charts requires it when the app starts. A removed dependency like this
// shows up only on a device, so it is checked here.
import pkg from '../package.json'

const deps = { ...pkg.dependencies }

test('the charts library has the gradient package it needs at startup', () => {
  expect(deps['react-native-gifted-charts']).toBeTruthy()
  expect(deps['expo-linear-gradient'] || deps['react-native-linear-gradient']).toBeTruthy()
})

test('what is declared is installed', () => {
  const fs = require('fs')
  const path = require('path')
  for (const name of Object.keys(deps)) {
    expect(fs.existsSync(path.join(__dirname, '..', 'node_modules', name, 'package.json'))).toBe(true)
  }
})
