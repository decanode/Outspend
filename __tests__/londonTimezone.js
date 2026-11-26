// Jest environment for tests that need a zone with daylight saving. Setting process.env.TZ
// inside a test file has no effect (the sandbox has its own process.env), so it is set here.
const NodeEnvironment = require('jest-environment-node').TestEnvironment

module.exports = class LondonEnvironment extends NodeEnvironment {
  async setup() {
    await super.setup()
    this.previousTz = process.env.TZ
    process.env.TZ = 'Europe/London'
  }

  async teardown() {
    if (this.previousTz === undefined) delete process.env.TZ
    else process.env.TZ = this.previousTz
    await super.teardown()
  }
}
