// Ellie's Slots. The server owns the reels, the wallet and the weekly allowance; these
// types only carry what it sends so the screen can draw it. The widget target compiles
// this file alongside Models.swift, because AppState names the casino state.
struct CasinoWallet: Codable, Equatable {
    let arcadeCoins: Int?
    let studyCoins: Int?
    let coins: Int?
}

struct HighRollerWin: Codable, Equatable {
    let line: Int
    let symbol: String
    let count: Int
    let payout: Int
    let cells: [[Int]]?
}

struct HighRollerRound: Codable, Equatable {
    // The engine's reel strips start as nulls and return them unchanged, so a blank cell is a
    // real payload value, not a missing one (DIP-186).
    let reels: [[String?]]
    let wins: [HighRollerWin]
    let payout: Int
    let scatters: Int
    // The unified casino round carries `mode`/`ticketsWon` instead of these two, so both decode
    // as absent there; the High Roller payload still sends them.
    let free: Bool?
    let freeSpinsAwarded: Int?
}

struct CasinoSpinResult: Decodable {
    let reels: [[String?]]
    let wins: [HighRollerWin]
    let payout: Int
    let scatters: Int
    let mode: String
    let betPerLine: Int
    let lines: Int
    let totalBet: Int
    let ticketsWon: Int
    let tickets: Int
    let casino: CasinoState
}

// Arcade Evolution M1: the House Gift, Coin Cache and Study Offers ride the casino
// block. All optional so an older server payload still decodes.
struct CasinoGift: Codable, Equatable {
    let available: Bool
    let amount: Int
    let first: Bool
}

struct CasinoCache: Codable, Equatable {
    let coins: Int
    let cap: Int
    let rate: Int
    let nextInMs: Int?
}

struct CasinoOfferReward: Codable, Equatable {
    let coins: Int?
    let tickets: Int?
}

struct CasinoOffer: Codable, Equatable, Identifiable {
    let kind: String
    let label: String
    let detail: String
    let reward: CasinoOfferReward
    let progress: Int
    let claimed: Bool
    let day: String
    var id: String { kind }
}

struct CasinoVisitReceipt: Codable {
    let gift: Int
    let cacheCoins: Int
    let coins: Int
    let casino: CasinoState
}

struct CasinoOfferClaimReceipt: Codable {
    let kind: String
    let reward: CasinoOfferReward
    let casino: CasinoState
}

struct CasinoState: Codable {
    let spins: Int
    let weekCoins: Int
    let week: String
    let room: Int
    let roomCap: Int
    let paytable: [String: [String: Int]]?
    let betOptions: [Int]?
    let maxLines: Int?
    let betPerLine: Int
    let lines: Int
    let lastRound: HighRollerRound?
    let boss: BossState?
    let wallet: CasinoWallet?
    let gift: CasinoGift?
    let cache: CasinoCache?
    let offers: [CasinoOffer]?
}

struct BossState: Codable {
    let name: String
    let hp: Int
    let maxHp: Int
    let bounty: Int
    let slain: Bool
    let week: String
}

struct BossStrikeReceipt: Codable {
    let damage: Int
    let hp: Int
    let slain: Bool
    let bounty: Int
    let coins: Int
    let boss: BossState
    let casino: CasinoState
}

struct BuyReceipt: Codable { let item: String; let cost: Int; let spins: Int?; let casino: CasinoState }
