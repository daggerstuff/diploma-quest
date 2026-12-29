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
    // as absent there; the High Roller payload still sends them. Ticket wins still light the
    // persisted fever fallback.
    let free: Bool?
    let freeSpinsAwarded: Int?
    let ticketsWon: Int?
    let machine: String?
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
    let jackpotPaid: Int?
    let machine: String?
    let levelUp: CasinoLevelUp?
    let bonus: CasinoBonusReceipt?
    let casino: CasinoState
}

// Celebration tiers mirror the web and Android clients (docs/CELEBRATION.md): the
// server receipt stays authoritative; the tier only chooses how loudly the machine
// celebrates. T3 jackpot/5-kind, T2 4-kind or >=25x the total bet, T1 any win.
enum ArcadeWinTier: String {
    case t0, t1, t2, t3
}

extension CasinoSpinResult {
    // A ticket receipt carries totalBet 0; its effective bet is the 20-line ticket
    // spin (1 × 20), so the 25× threshold stays a real big win rather than 25 coins.
    var effectiveBet: Int {
        if totalBet > 0 { return totalBet }
        return max(betPerLine * lines, 1)
    }

    var winTier: ArcadeWinTier {
        if (jackpotPaid ?? 0) > 0 || wins.contains(where: { $0.count >= 5 }) { return .t3 }
        if wins.contains(where: { $0.count >= 4 }) || payout >= 25 * effectiveBet { return .t2 }
        if payout > 0 || ticketsWon > 0 { return .t1 }
        return .t0
    }

    // Honest anticipation (docs/CELEBRATION.md): the last reel mattered when reels
    // 0-3 of an active payline already agree on one paying symbol — wilds count as
    // either — so reel 4 decides whether the line completes. The outcome is fixed
    // server-side; this only slows the reveal. Scatter/jackpot receipts always
    // qualify: their drama lives on the last reel too.
    func lastReelMattered(paylines: [[Int]]?, wild: String, scatter: String, lines: Int) -> Bool {
        if (jackpotPaid ?? 0) > 0 || scatters >= 3 { return true }
        guard reels.count >= 4, let paylines, !paylines.isEmpty else { return false }
        for pattern in paylines.prefix(min(lines, paylines.count)) where pattern.count == 5 {
            var base: String?
            var agree = true
            var seenWild = false
            for reel in 0..<4 {
                let sym = reels[reel].indices.contains(pattern[reel]) ? reels[reel][pattern[reel]] : nil
                if sym == wild {
                    seenWild = true
                    continue
                }
                if sym == scatter {
                    agree = false
                    break
                }
                guard let sym else {
                    agree = false
                    break
                }
                if base == nil {
                    base = sym
                } else if sym != base {
                    agree = false
                    break
                }
            }
            if agree && (base != nil || seenWild) { return true }
        }
        return false
    }
}

// Arcade Evolution M2 receipt extras: the chest pick/answer replies.
struct CasinoBonusReceipt: Decodable {
    let pending: Bool?
    let picked: Bool?
    let prize: CasinoBonusPrize?
    let scholar: CasinoScholar?
}

// Arcade Evolution M3: world machines, the arcade level and the machine picker.
// `glyphs` maps symbol ids to display glyphs for reskinned machines; classic
// leaves it nil and the reel atlas draws the art.
struct CasinoMachine: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let subtitle: String?
    let locked: Bool
    let unlockHint: String?
    let glyphs: [String: String]?
    // Payline/wild/scatter contract for honest anticipation (docs/CELEBRATION.md).
    let paylines: [[Int]]?
    let wild: String?
    let scatter: String?
    let featured: Bool?
}

struct CasinoLevel: Codable, Equatable {
    let level: Int
    let xp: Int
    let xpForLevel: Int
    let intoLevel: Int
    let needed: Int?
}

struct CasinoLevelUp: Codable, Equatable {
    let level: Int
    let gift: Int
    let levels: [Int]?
}

struct CasinoMachineReceipt: Codable {
    let machine: String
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

// Arcade Evolution M2: the Vault Jackpot meter, comped respins and the bonus chest.
// `bonus` is absent until a 4+ kind opens it; `scholar` appears only while the
// Scholar's question is unanswered, so a reload never leaks the hidden prizes.
struct CasinoJackpot: Codable, Equatable {
    let pool: Int
    let cap: Int
    let seed: Int
}

struct CasinoBonusPrize: Codable, Equatable {
    let kind: String
    let coins: Int?
    let spins: Int?
    let count: Int?
}

struct CasinoScholar: Codable, Equatable {
    let question: String
    let options: [String]
    let module: String
    let course: String
}

struct CasinoBonus: Codable, Equatable {
    let pending: Bool
    let picked: Bool
    let options: Int?
    let prize: CasinoBonusPrize?
    let scholar: CasinoScholar?
}

struct CasinoBonusPickReceipt: Codable {
    let prize: CasinoBonusPrize?
    let scholar: CasinoScholar?
    let casino: CasinoState
}

struct CasinoBonusAnswerReceipt: Codable {
    let correct: Bool
    let paid: Int
    let voided: Bool?
    let capped: Bool?
    let prize: CasinoBonusPrize?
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
    let jackpot: CasinoJackpot?
    let freeRespins: Int?
    let bonus: CasinoBonus?
    let machine: String?
    let machines: [CasinoMachine]?
    let level: CasinoLevel?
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
