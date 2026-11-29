// Holds capture links until the app may show them (ready, set up and unlocked). A link that arrives
// earlier is kept in memory, never added: delivery only hands the text to the confirmation step.

export const MAX_WAITING_LINKS = 5

/** parse: link -> text or null. offer: shows the text to the user and asks before adding. */
export const createLinkInbox = (parse, offer) => {
  let open = false
  const waiting = []
  const flush = () => {
    while (open && waiting.length) offer(waiting.shift())
  }
  return {
    receive: (url) => {
      const text = parse(url)
      if (!text || waiting.includes(text)) return
      waiting.push(text)
      if (waiting.length > MAX_WAITING_LINKS) waiting.shift()
      flush()
    },
    setOpen: (value) => {
      open = !!value
      flush()
    },
  }
}
