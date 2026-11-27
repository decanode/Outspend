// Bundled India merchant and biller names (DESIGN.md N13). Data only; matched by services/MerchantMatcher.
// Updates arrive with app updates. No UPI ids are listed because none could be confirmed: match by name.
//
// Aliases are '|' separated, lower case, letters, digits and spaces only, and match whole words.
// Truncated spellings that bank messages produce are listed as their own aliases.
// confidence: 'sure' applies automatically, 'suggest' is shown for confirmation, null means the
// name alone says nothing (a wallet or payments bank whose name contains a brand).
// exact: for short or common words and for words that are also personal names. They match only when
// every other word in the payee is business filler ("Ola India" yes, "Ola Thomas" no).

const SURE = 'sure'
const SUGGEST = 'suggest'

/** [id, display name, aliases, confidence, extra] */
const list = (kind, group, sub, rows) => rows.map(([id, name, aliases, confidence = SURE, extra]) => ({
  id, name, aliases: aliases.split('|'), kind, group, sub, confidence, ...extra,
}))
const spend = (group, rows, sub = null) => list('SPEND', group, sub, rows)

const EXACT = { exact: true }
// A lender's name is only a suggestion until the message also says it is an instalment.
const EMI_CLUE = { clues: [{ words: ['emi', 'loan repayment'], kind: 'LOAN', confidence: SURE }] }

const FOOD = [
  ...spend('food', [
    ['swiggy', 'Swiggy', 'swiggy|swiggy limited|swiggy ltd|swiggylimited|bundl technologies|bundl technolog|bundl tech'],
    ['zomato', 'Zomato', 'zomato|zomato ltd|zomato limited|zomatoonline|zomato online'],
    ['eternal', 'Zomato', 'eternal limited|eternal ltd', SUGGEST, EXACT],
    ['eatsure', 'EatSure', 'eatsure|faasos|behrouz biryani'],
  ], 'delivery'),
  ...spend('food', [
    ['dominos', "Domino's", 'dominos|dominos pizza|domino s|domino s pizza|jubilant foodworks|jubilant foodwork'],
    ['mcdonalds', "McDonald's", 'mcdonalds|mc donalds|mcdonald s|hardcastle restaurants'],
    ['kfc', 'KFC', 'kfc', SURE, EXACT],
    ['pizzahut', 'Pizza Hut', 'pizza hut|pizzahut'],
    ['burgerking', 'Burger King', 'burger king|burgerking'],
    ['subway', 'Subway', 'subway', SUGGEST, EXACT],
    ['starbucks', 'Starbucks', 'starbucks|tata starbucks'],
    ['chaayos', 'Chaayos', 'chaayos'],
    ['chaipoint', 'Chai Point', 'chai point', SURE, EXACT],
    ['ccd', 'Cafe Coffee Day', 'cafe coffee day|coffee day global'],
    ['haldirams', "Haldiram's", 'haldirams|haldiram s|haldiram', SUGGEST],
    ['barbeque', 'Barbeque Nation', 'barbeque nation|barbequenation'],
    ['a2b', 'Adyar Ananda Bhavan', 'adyar ananda bhavan'],
    ['saravana', 'Saravana Bhavan', 'saravana bhavan|saravanaa bhavan', SUGGEST],
  ], 'dining'),
  ...spend('food', [
    ['instamart', 'Swiggy Instamart', 'swiggy instamart|swiggyinstamart|instamart'],
    ['zepto', 'Zepto', 'zepto|zeptonow|zepto marketplace|kiranakart|kiranakart technologies'],
    ['blinkit', 'Blinkit', 'blinkit|blink commerce|grofers'],
    ['bigbasket', 'BigBasket', 'bigbasket|big basket|bbnow|bbdaily|innovative retail concepts|innovative retail conc|supermarket grocery supplies'],
    ['jiomart', 'JioMart', 'jiomart|jio mart'],
    ['amazonfresh', 'Amazon Fresh', 'amazon fresh|amazonfresh'],
    ['dmart', 'DMart', 'dmart|d mart|avenue supermarts|avenue supermart'],
    ['reliancefresh', 'Reliance Fresh', 'reliance fresh|reliance smart|smart bazaar'],
    ['more', 'More Supermarket', 'more retail|more supermarket|more megastore'],
    ['spencers', "Spencer's", 'spencers retail|spencer s retail'],
    ['naturesbasket', "Nature's Basket", 'natures basket|nature s basket'],
    ['ratnadeep', 'Ratnadeep', 'ratnadeep super|ratnadeep retail'],
    ['nilgiris', 'Nilgiris', 'nilgiris supermarket'],
    ['licious', 'Licious', 'licious|delightful gourmet', SURE, EXACT],
    ['freshtohome', 'FreshToHome', 'freshtohome|fresh to home'],
    ['countrydelight', 'Country Delight', 'country delight|countrydelight'],
    ['milkbasket', 'Milkbasket', 'milkbasket'],
  ], 'groceries'),
]

const TRANSPORT = spend('transport', [
  ['uber', 'Uber', 'uber|uber india|uber india systems|uber rides|uber trip', SURE, EXACT],
  ['ola', 'Ola', 'ola|olacabs|ola cabs|ola money|ani technologies', SUGGEST, EXACT],
  ['rapido', 'Rapido', 'rapido|roppen transportation|roppen transport', SURE, EXACT],
  ['nammayatri', 'Namma Yatri', 'namma yatri|nammayatri'],
  ['blusmart', 'BluSmart', 'blusmart|blu smart mobility'],
  ['dmrc', 'Delhi Metro', 'dmrc|delhi metro|delhi metro rail'],
  ['bmrcl', 'Namma Metro', 'bmrcl|namma metro|bangalore metro rail'],
  ['cmrl', 'Chennai Metro', 'cmrl|chennai metro|chennai metro rail'],
  ['metros', 'Metro rail', 'hyderabad metro rail|l and t metro|kochi metro|mumbai metro|maha metro|kolkata metro|lucknow metro'],
  ['buses', 'State transport', 'ksrtc|tnstc|msrtc|apsrtc|tsrtc|tgsrtc|gsrtc|upsrtc|bmtc'],
  ['fastag', 'FASTag', 'fastag|fas tag|netc fastag|fastag recharge|ihmcl'],
  // Fuel
  ['iocl', 'Indian Oil', 'indian oil|indianoil|iocl|indian oil corporation|indian oil corp', SUGGEST],
  ['bpcl', 'Bharat Petroleum', 'bpcl|bharat petroleum|bharat petrole'],
  ['hpcl', 'HP petrol', 'hpcl|hindustan petroleum|hindustan petrole|hp petrol pump|hp petrol'],
  ['shell', 'Shell', 'shell petrol|shell fuel|shell india markets'],
  ['nayara', 'Nayara Energy', 'nayara energy'],
])

const BILLS = spend('bills', [
  // Electricity
  ['bescom', 'BESCOM', 'bescom|bangalore electricity supply|bangalore electricity supp|bengaluru electricity supply'],
  ['karnataka_power', 'Karnataka electricity', 'mescom|hescom|gescom|chescom'],
  ['tneb', 'TNEB', 'tneb|tangedco|tnpdcl|tamil nadu electricity|tamilnadu electricity'],
  ['kseb', 'KSEB', 'kseb|kseb ltd|kerala state electricity'],
  ['ap_power', 'Andhra Pradesh electricity', 'apspdcl|apepdcl|apcpdcl'],
  ['ts_power', 'Telangana electricity', 'tsspdcl|tgspdcl|tsnpdcl|tgnpdcl'],
  ['msedcl', 'Mahavitaran', 'msedcl|mahavitaran|mahadiscom'],
  ['mumbai_power', 'Mumbai electricity', 'adani electricity|best undertaking'],
  ['tatapower', 'Tata Power', 'tata power|tatapower|tata power ddl|tpddl'],
  ['torrent', 'Torrent Power', 'torrent power'],
  ['bses', 'BSES', 'bses|bses rajdhani|bses yamuna'],
  ['gujarat_power', 'Gujarat electricity', 'pgvcl|dgvcl|mgvcl|ugvcl'],
  ['up_power', 'Uttar Pradesh electricity', 'uppcl|pvvnl|mvvnl|dvvnl|puvvnl'],
  ['rajasthan_power', 'Rajasthan electricity', 'jvvnl|avvnl|jdvvnl'],
  ['north_power', 'Electricity bill', 'pspcl|dhbvn|uhbvn|hpsebl|upcl|jbvnl|nbpdcl|sbpdcl'],
  ['east_power', 'Electricity bill', 'wbsedcl|cesc|tpcodl|tpnodl|tpsodl|tpwodl|apdcl'],
  ['mp_power', 'Electricity bill', 'mppkvvcl|mpmkvvcl|cspdcl'],
  // Water
  ['water', 'Water board', 'bwssb|hmwssb|cmwssb|chennai metrowater|delhi jal board|kerala water authority'],
  // Gas
  ['indane', 'Indane gas', 'indane|indane gas'],
  ['bharatgas', 'Bharatgas', 'bharatgas|bharat gas'],
  ['hpgas', 'HP Gas', 'hp gas|hpgas'],
  ['pipedgas', 'Piped gas', 'indraprastha gas|mahanagar gas|gujarat gas|adani total gas|adani gas|maharashtra natural gas'],
  // Telecom, broadband and DTH
  ['airtel', 'Airtel', 'airtel|bharti airtel|airtel prepaid|airtel postpaid|airtel broadband|airtel xstream|airtel recharge'],
  ['jio', 'Jio', 'jio|reliance jio|reliance jio infocomm|jio prepaid|jio postpaid|jio recharge|jiofiber|jio fiber|jio fibre', SURE, EXACT],
  ['vi', 'Vi', 'vodafone idea|vodafone|vi prepaid|vi postpaid'],
  ['bsnl', 'BSNL', 'bsnl|bharat sanchar nigam'],
  ['act', 'ACT Fibernet', 'act fibernet|actfibernet|atria convergence'],
  ['broadband', 'Broadband', 'hathway|excitel|tikona|asianet broadband|asianet satellite'],
  ['dth', 'DTH', 'tata play|tatasky|tata sky|dish tv|dishtv|sun direct'],
])

const FUN = spend('fun', [
  ['netflix', 'Netflix', 'netflix|netflix com|netflix entertainment'],
  ['primevideo', 'Prime Video', 'prime video|primevideo'],
  ['hotstar', 'JioHotstar', 'hotstar|disney hotstar|jiohotstar|jio hotstar|jiocinema|jio cinema'],
  ['spotify', 'Spotify', 'spotify|spotify india'],
  ['youtube', 'YouTube Premium', 'youtube premium|youtubepremium'],
  ['sonyliv', 'SonyLIV', 'sonyliv|sony liv'],
  ['zee5', 'ZEE5', 'zee5'],
  ['sunnxt', 'Sun NXT', 'sun nxt|sunnxt'],
  ['hoichoi', 'hoichoi', 'hoichoi'],
  ['gaana', 'Gaana', 'gaana', SURE, EXACT],
  ['jiosaavn', 'JioSaavn', 'jiosaavn|jio saavn'],
  ['bookmyshow', 'BookMyShow', 'bookmyshow|book my show|bigtree entertainment'],
  ['pvr', 'PVR INOX', 'pvr inox|pvr cinemas|pvr limited|inox leisure|inox movies|cinepolis'],
])

const SHOPPING = spend('shopping', [
  // Mixed sellers: groceries, bills and gifts also go through these, so only a suggestion.
  ['amazon', 'Amazon', 'amazon|amazon in|amazon india|amazon seller services|amazon retail', SUGGEST],
  ['flipkart', 'Flipkart', 'flipkart|flipkart internet', SUGGEST],
  ['meesho', 'Meesho', 'meesho|fashnear'],
  ['myntra', 'Myntra', 'myntra|myntra designs'],
  ['ajio', 'AJIO', 'ajio'],
  ['nykaafashion', 'Nykaa Fashion', 'nykaa fashion'],
  ['tatacliq', 'Tata CLiQ', 'tata cliq|tatacliq'],
  ['snapdeal', 'Snapdeal', 'snapdeal'],
  ['croma', 'Croma', 'croma|infiniti retail', SURE, EXACT],
  ['reliancedigital', 'Reliance Digital', 'reliance digital'],
  ['vijaysales', 'Vijay Sales', 'vijay sales', SURE, EXACT],
  ['mobilestores', 'Mobile store', 'poorvika mobiles|sangeetha mobiles'],
  ['decathlon', 'Decathlon', 'decathlon|decathlon sports'],
  ['fashionstores', 'Clothing store', 'shoppers stop|pantaloons|max fashion|westside|zudio', SUGGEST, EXACT],
  ['lifestylestore', 'Lifestyle', 'lifestyle stores|lifestyle international'],
  ['zara', 'Zara', 'zara', SUGGEST, EXACT],
  ['sportswear', 'Clothing store', 'uniqlo|adidas india|nike india|puma sports'],
  ['ikea', 'IKEA', 'ikea|ikea india'],
  ['lenskart', 'Lenskart', 'lenskart'],
])

const CARE = spend('care', [
  ['nykaa', 'Nykaa', 'nykaa|fsn e commerce', SUGGEST],
  ['salons', 'Salon', 'naturals salon|lakme salon|green trends salon|jawed habib', SUGGEST],
])

const HOME = spend('home', [
  ['urbancompany', 'Urban Company', 'urban company|urbancompany|urbanclap', SUGGEST],
  ['nobroker', 'NoBroker', 'nobroker', SUGGEST],
  ['furniture', 'Furniture store', 'pepperfry|urban ladder'],
])

const HEALTH = spend('health', [
  ['apollopharmacy', 'Apollo Pharmacy', 'apollo pharmacy|apollo pharmac|apollo pharmacies'],
  ['apollo247', 'Apollo 24|7', 'apollo 247|apollo247|apollo 24 7'],
  ['apollohospital', 'Apollo Hospitals', 'apollo hospitals|apollo hospital|apollo clinic'],
  ['medplus', 'MedPlus', 'medplus|med plus pharmacy|medplus health'],
  ['pharmeasy', 'PharmEasy', 'pharmeasy|pharm easy'],
  ['1mg', 'Tata 1mg', 'tata 1mg|1mg|tata1mg'],
  ['netmeds', 'Netmeds', 'netmeds'],
  ['wellness', 'Wellness Forever', 'wellness forever'],
  ['hospitals', 'Hospital', 'fortis hospital|fortis healthcare|manipal hospital|manipal hospitals|narayana health|narayana hrudayalaya|max hospital|max healthcare|aster hospital|aster medcity|kauvery hospital|medanta'],
  ['labs', 'Diagnostics', 'dr lal pathlabs|lal pathlabs|thyrocare|metropolis healthcare|redcliffe labs'],
  ['practo', 'Practo', 'practo'],
  ['cultfit', 'cult.fit', 'cult fit|cultfit|curefit|cure fit', SUGGEST],
])

const TRAVEL = spend('travel', [
  ['irctc', 'IRCTC', 'irctc|irctc ltd'],
  ['indigoair', 'IndiGo', 'indigo airlines|indigo airline|interglobe aviation|goindigo'],
  ['indigo', 'IndiGo', 'indigo', SUGGEST, EXACT],
  ['airindia', 'Air India', 'air india|airindia|air india express'],
  ['airlines', 'Airline', 'akasa air|spicejet'],
  ['makemytrip', 'MakeMyTrip', 'makemytrip|make my trip'],
  ['goibibo', 'Goibibo', 'goibibo'],
  ['cleartrip', 'Cleartrip', 'cleartrip'],
  ['yatra', 'Yatra', 'yatra online|yatra com'],
  ['ixigo', 'ixigo', 'ixigo'],
  ['easemytrip', 'EaseMyTrip', 'easemytrip|ease my trip'],
  ['redbus', 'redBus', 'redbus'],
  ['abhibus', 'AbhiBus', 'abhibus'],
  ['oyo', 'OYO', 'oyo|oyo rooms|oravel stays', SURE, EXACT],
  ['agoda', 'Agoda', 'agoda'],
  ['airbnb', 'Airbnb', 'airbnb'],
  ['bookingcom', 'Booking.com', 'booking com'],
])

const EDUCATION = spend('family', [
  ['byjus', "BYJU'S", 'byjus|byju s'],
  ['unacademy', 'Unacademy', 'unacademy'],
  ['physicswallah', 'Physics Wallah', 'physics wallah|physicswallah'],
  ['courses', 'Online course', 'udemy|coursera|upgrad education|vedantu'],
  ['schoolfee', 'School or college fees', 'school fee|school fees|college fee|college fees|tuition fee|tuition fees', SUGGEST],
])

const FEES = spend('fees', [
  // Insurers
  ['licindia', 'LIC', 'lic of india|life insurance corporation|life insurance corp|lic premium|licofindia'],
  ['lic', 'LIC', 'lic', SUGGEST, EXACT],
  ['lifeinsurers', 'Life insurance', 'hdfc life|sbi life|icici prudential life|icici pru life|max life|axis max life|tata aia|bajaj allianz life|kotak life'],
  ['insurers', 'Insurance', 'star health|niva bupa|care health insurance|hdfc ergo|icici lombard|bajaj allianz general|bajaj allianz gen|tata aig|new india assurance|united india insurance|national insurance|oriental insurance|go digit|digit insurance|acko general'],
  ['policybazaar', 'Policybazaar', 'policybazaar|policy bazaar', SUGGEST],
  // Tax and government dues
  ['incometax', 'Income tax', 'income tax|incometax|income tax department|cbdt'],
  ['gst', 'GST', 'gst payment|goods and services tax'],
  ['propertytax', 'Property tax', 'property tax|bbmp property tax'],
])

const GIFTS = spend('gifts', [
  ['relief', 'Donation', 'pm cares|pmcares|prime minister relief fund|chief minister relief fund|cm relief fund|cmdrf'],
  ['charities', 'Donation', 'giveindia|give india foundation|akshaya patra|helpage india'],
  ['crowdfunding', 'Donation', 'ketto|milaap', SUGGEST, EXACT],
])

const PETS = spend('pets', [
  ['petstores', 'Pet store', 'heads up for tails|supertails'],
])

const INVEST = list('INVEST', null, null, [
  ['zerodha', 'Zerodha', 'zerodha|zerodha broking|zerodha brok'],
  ['groww', 'Groww', 'groww|nextbillion technology|groww invest tech', SUGGEST],
  ['upstox', 'Upstox', 'upstox|rksv securities'],
  ['angelone', 'Angel One', 'angel one|angelone|angel broking', SURE, EXACT],
  ['brokers', 'Broker', 'icici securities|icicidirect|hdfc securities|kotak securities|sbi securities|sbicap securities|motilal oswal|5paisa'],
  ['kuvera', 'Kuvera', 'kuvera'],
  ['mfplatforms', 'Mutual fund platform', 'mf utilities|mfcentral|bse star mf|bsestarmf|nse mfss|etmoney|et money'],
  ['clearing', 'Indian Clearing Corp', 'indian clearing corporation|indian clearing corp', SUGGEST],
  ['mutualfund', 'Mutual fund', 'mutual fund|mutual funds|mutualfund'],
  ['ppf', 'PPF', 'ppf|public provident fund', SURE, EXACT],
  ['nps', 'NPS', 'nps trust|national pension system|national pension scheme|enps'],
  ['sgb', 'Sovereign Gold Bond', 'sovereign gold bond'],
])

const LOANS = list('LOAN', null, null, [
  ['bajajfinance', 'Bajaj Finance', 'bajaj finance|bajaj finance ltd|bajaj finance limi|bajaj finserv', SUGGEST, EMI_CLUE],
  ['lenders', 'Lender', 'home credit india|tata capital|hdb financial|muthoot finance|manappuram finance|shriram finance|mahindra finance|cholamandalam finance|l and t finance|aditya birla finance|iifl finance|hero fincorp|tvs credit', SUGGEST, EMI_CLUE],
  ['housingfinance', 'Housing finance', 'lic housing finance|lic housing fin|lichfl|pnb housing finance', SUGGEST, EMI_CLUE],
])

// The card bill app also takes rent and other bills.
const TRANSFERS = list('TRANSFER', null, null, [
  ['cred', 'CRED', 'cred|cred club|dreamplug', SUGGEST, EXACT],
])

// Names that say nothing by themselves. A longer alias here beats a shorter brand inside it.
const UNDECIDED = list(null, null, null, [
  ['amazonpay', 'Amazon Pay', 'amazon pay|amazonpay|amazon pay india|amazon pay in', null],
  ['airtelbank', 'Airtel Payments Bank', 'airtel payments bank|airtel payment bank|airtel money', null],
  ['jiobank', 'Jio payments', 'jio payments bank|jio payment bank|jio financial', null],
])

export const INDIA_MERCHANTS = [
  ...FOOD, ...TRANSPORT, ...BILLS, ...FUN, ...SHOPPING, ...CARE, ...HOME, ...HEALTH, ...TRAVEL,
  ...EDUCATION, ...FEES, ...GIFTS, ...PETS, ...INVEST, ...LOANS, ...TRANSFERS, ...UNDECIDED,
]

/**
 * Short names that people also carry. Alone as a payee (or as the whole UPI id name) they are only
 * a suggestion; one of these words in the message, or any other word beside them, settles it.
 */
export const AMBIGUOUS_ALONE = {
  jio: ['recharge', 'prepaid', 'postpaid', 'fiber', 'fibre', 'broadband'],
  oyo: ['hotel', 'rooms', 'booking'],
  gaana: ['subscription', 'music'],
}

/** Payment apps and gateways: ignored around a brand, and alone they decide nothing. */
export const GATEWAY_WORDS = [
  'razorpay', 'razorpaysoftware', 'rzp', 'payu', 'payumoney', 'billdesk', 'ccavenue', 'cashfree', 'paytm',
  'phonepe', 'gpay', 'googlepay', 'bharatpe', 'pinelabs', 'instamojo', 'juspay', 'mswipe', 'easebuzz', 'bbps',
]
