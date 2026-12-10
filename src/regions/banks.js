// Banks offered when an account is set up, and used to recognise a bank in a message.
//   name:    what is shown and stored
//   short:   the short name offered by default
//   aliases: how the bank appears in message text and inside sender ids (VM-HDFCBK, AX-SBIUPI-S)
// Another country can add its list here; with no list the user types the name.

const bank = (name, short, aliases) => ({ name, short, aliases })

const IN_BANKS = [
  bank('HDFC Bank', 'HDFC', ['HDFC']),
  bank('State Bank of India', 'SBI', ['SBI', 'State Bank of India', 'SBIN']),
  bank('ICICI Bank', 'ICICI', ['ICICI']),
  bank('Axis Bank', 'Axis', ['Axis', 'AXISBK']),
  bank('Kotak Mahindra Bank', 'Kotak', ['Kotak', 'KOTAKB']),
  bank('Punjab National Bank', 'PNB', ['PNB', 'Punjab National Bank']),
  bank('Bank of Baroda', 'BoB', ['Bank of Baroda', 'BOBTXN', 'BOBSMS', 'BARODA', 'BOBCRD', 'BOB']),
  bank('Canara Bank', 'Canara', ['Canara', 'CANBNK']),
  bank('Union Bank of India', 'Union', ['Union Bank of India', 'Union Bank', 'UNIONB', 'UBOI']),
  bank('IndusInd Bank', 'IndusInd', ['IndusInd', 'INDUSB']),
  bank('IDFC FIRST Bank', 'IDFC', ['IDFC']),
  bank('Yes Bank', 'Yes Bank', ['Yes Bank', 'YESBNK', 'YESBANK']),
  bank('Federal Bank', 'Federal', ['Federal Bank', 'FEDBNK', 'FEDBANK']),
  bank('IDBI Bank', 'IDBI', ['IDBI']),
  bank('Indian Bank', 'Indian Bank', ['Indian Bank', 'INDBNK']),
  bank('Indian Overseas Bank', 'IOB', ['IOB', 'Indian Overseas Bank', 'IOBCHN']),
  bank('Bank of India', 'BOI', ['Bank of India', 'BOIIND', 'BOI']),
  bank('RBL Bank', 'RBL', ['RBL']),
  bank('AU Small Finance Bank', 'AU Bank', ['AU Bank', 'AU Small Finance', 'AUBANK']),
  bank('South Indian Bank', 'SIB', ['South Indian Bank', 'SIBSMS']),
  bank('Karur Vysya Bank', 'KVB', ['KVB', 'Karur Vysya']),
  bank('City Union Bank', 'CUB', ['City Union', 'CUBANK', 'CUBLTD']),
  bank('DBS Bank', 'DBS', ['DBS']),
  bank('HSBC', 'HSBC', ['HSBC']),
  bank('Standard Chartered', 'StanChart', ['Standard Chartered', 'StanChart', 'SCBANK', 'SCBNK']),
  bank('American Express', 'Amex', ['Amex', 'American Express', 'AMEXIN']),
  bank('OneCard', 'OneCard', ['OneCard', 'ONECRD']),
  bank('Paytm', 'Paytm', ['Paytm']),
]

const BY_REGION = { IN: IN_BANKS }

export const banksFor = (regionId) => BY_REGION[regionId] || []
