import Foundation
import SwiftUI

// Celebration layer (docs/CELEBRATION.md): one shot per settled spin — a tier-tinted
// glow swells behind the cabinet while coins arc up toward the wallet metrics. T1/T2/T3
// scale the coin count; the caller never shows it under Reduce Motion.
struct CelebrationArc: View {
    let tier: ArcadeWinTier
    let amount: Int
    let start: Date
    let coinCount: Int
    let from: CGPoint
    let to: CGPoint

    private var glowColor: Color {
        switch tier {
        case .t1: return PigUpPalette.goldBezel
        case .t2: return Color(red: 0.49, green: 0.98, blue: 1.0)
        case .t3: return PigUpPalette.goldBright
        case .t0: return PigUpPalette.goldBezel
        }
    }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { timeline in
            let t = min(max(timeline.date.timeIntervalSince(start) / 1.6, 0), 1)
            Canvas { context, size in
                let boardCenter = from
                let glow = (1 - t) * (tier == .t3 ? 0.5 : 0.35)
                if glow > 0 {
                    let radius = min(size.width, size.height) * 0.65
                    let rect = CGRect(
                        x: boardCenter.x - radius,
                        y: boardCenter.y - radius,
                        width: radius * 2,
                        height: radius * 2
                    )
                    context.fill(
                        Path(ellipseIn: rect),
                        with: .radialGradient(
                            Gradient(colors: [glowColor.opacity(glow), .clear]),
                            center: boardCenter,
                            startRadius: 0,
                            endRadius: radius
                        )
                    )
                }
                // Ticket-only T1 wins still render their particles: the gate is the
                // tier's coin budget, not the monetary amount (docs/CELEBRATION.md).
                guard coinCount > 0 else { return }
                let target = to
                let lift = max(80, abs(boardCenter.y - target.y) * 0.35)
                let control = CGPoint(x: (boardCenter.x + target.x) / 2, y: min(boardCenter.y, target.y) - lift)
                let waves = (tier == .t2 || tier == .t3) ? 2 : 1
                let perWave = max(1, coinCount / waves)
                for wave in 0..<waves {
                    for i in 0..<perWave {
                        let index = wave * perWave + i
                        let delay = Double(wave) * 0.22 + Double(i) * 0.025
                        let local = min(max((t - delay) / (1 - delay), 0), 1)
                        guard local > 0 else { continue }
                        let u = 1 - local
                        let jitter = CGFloat((index * 37) % 11 - 5) * 1.5
                        let x = u * u * boardCenter.x + 2 * u * local * control.x + local * local * target.x + jitter
                        let y = u * u * boardCenter.y + 2 * u * local * control.y + local * local * target.y + CGFloat((index * 53) % 11 - 5) * 1.5
                        let alpha = local > 0.82 ? max((1 - local) / 0.18, 0) : 1.0
                        let coin = CGRect(x: x - size.width * 0.012, y: y - size.width * 0.012, width: size.width * 0.024, height: size.width * 0.024)
                        context.fill(Path(ellipseIn: coin), with: .color(glowColor.opacity(alpha)))
                    }
                }
            }
        }
    }
}

struct ArcadeFrameKey: PreferenceKey {
    static var defaultValue: [String: CGRect] = [:]
    static func reduce(value: inout [String: CGRect], nextValue: () -> [String: CGRect]) {
        value.merge(nextValue(), uniquingKeysWith: { _, new in new })
    }
}

enum PigUpPalette {
    static let roomTop = QuestTheme.roomMid
    static let roomDeep = QuestTheme.room
    static let roomGlow = QuestTheme.roomCrown
    static let feverTop = Color(red: 0.200, green: 0.133, blue: 0.302)
    static let feverDeep = Color(red: 0.063, green: 0.043, blue: 0.125)
    static let feverGlow = Color(red: 0.812, green: 0.416, blue: 0.651)
    static let goldBright = Color(red: 1.000, green: 0.953, blue: 0.847)
    static let goldBezel = QuestTheme.gold
    static let goldDeep = Color(red: 0.651, green: 0.420, blue: 0.157)
    static let goldInk = Color(red: 0.071, green: 0.055, blue: 0.157)
    static let grandTop = Color(red: 0.361, green: 0.227, blue: 0.110)
    static let grandBottom = Color(red: 0.165, green: 0.102, blue: 0.071)
    static let majorTop = Color(red: 0.431, green: 0.180, blue: 0.384)
    static let majorBottom = Color(red: 0.173, green: 0.078, blue: 0.220)
    static let minorTop = Color(red: 0.094, green: 0.227, blue: 0.361)
    static let minorBottom = Color(red: 0.059, green: 0.110, blue: 0.212)
    static let miniTop = Color(red: 0.110, green: 0.290, blue: 0.251)
    static let miniBottom = Color(red: 0.055, green: 0.149, blue: 0.141)
}

struct PigUpTierPlaque: View {
    let tier: String
    let value: String
    let subtitle: String
    let top: Color
    let bottom: Color

    var body: some View {
        VStack(spacing: 1) {
            Text(tier)
                .font(QuestFont.display(9, weight: .bold))
                .tracking(1)
                .foregroundStyle(PigUpPalette.goldBright)
            Text(value)
                .font(QuestFont.display(15, weight: .bold))
                .monospacedDigit()
                .foregroundStyle(.white)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
            Text(subtitle)
                .font(.caption2.bold())
                .foregroundStyle(.white.opacity(0.88))
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 6)
        .padding(.horizontal, 6)
        .background(
            LinearGradient(colors: [top, bottom], startPoint: .top, endPoint: .bottom),
            in: RoundedRectangle(cornerRadius: 10, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(PigUpPalette.goldBezel, lineWidth: 1.5)
        )
    }
}

struct RecentChip: Identifiable {
    let id = UUID()
    let text: String
    let won: Bool
}

// T3 takeover (docs/CELEBRATION.md): a dismissible full-stage cover with Ellie,
// the server's exact total counting up, and an optional level-up line riding
// along instead of being dropped. The vault flag picks the jackpot title.
struct ArcadeT3Takeover: Identifiable {
    let id = UUID()
    let total: Int
    let vault: Bool
    let levelLine: String?
}

struct ArcadeT3View: View {
    let takeover: ArcadeT3Takeover
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shownTotal = 0

    var body: some View {
        ZStack {
            Color.black.opacity(0.78).ignoresSafeArea()
            VStack(spacing: 14) {
                Image("EllieJackpot")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 150, height: 175)
                    .accessibilityLabel("Ellie celebrates the jackpot")
                    .accessibilityIdentifier("arcade-t3-ellie")
                Text((takeover.vault ? "VAULT JACKPOT!" : "JACKPOT!").uppercased())
                    .font(QuestFont.pixel(12))
                    .tracking(1.2)
                    .foregroundStyle(PigUpPalette.goldBright)
                    .accessibilityIdentifier("arcade-t3-title")
                Text("+\(shownTotal) arcade coins")
                    .font(QuestFont.display(26, weight: .bold))
                    .monospacedDigit()
                    .foregroundStyle(QuestTheme.gold)
                    .contentTransition(.numericText())
                    .accessibilityIdentifier("arcade-t3-total")
                if let levelLine = takeover.levelLine {
                    Text(levelLine)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Button("Continue adventure") { dismiss() }
                    .buttonStyle(.borderedProminent)
                    .tint(QuestTheme.violet)
                    .foregroundStyle(QuestTheme.ink)
                    .padding(.top, 6)
                    .accessibilityIdentifier("arcade-t3-continue")
            }
            .padding(28)
            .background(QuestTheme.card.opacity(0.95), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .padding(40)
        }
        .onAppear {
            if reduceMotion {
                shownTotal = takeover.total
            } else {
                withAnimation(.easeOut(duration: 0.9)) { shownTotal = takeover.total }
            }
        }
    }
}

// Ambient life (docs/CELEBRATION.md): an idle neon wash and sparse drifting coins
// behind the cabinet. The caller composes this only while the arcade is active,
// motion is allowed and no spin is in flight, so a hidden or reduced-motion
// client never pays for it.
struct AmbientArcade: View {
    var body: some View {
        TimelineView(.animation(minimumInterval: 0.1)) { timeline in
            AmbientArcadeCanvas(date: timeline.date)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct AmbientArcadeCanvas: View {
    let date: Date

    var body: some View {
        Canvas { context, size in
            let phase = date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 9) / 9
            let pulse = 0.5 + 0.5 * sin(phase * 2 * .pi)
            let wash = CGRect(x: 0, y: 0, width: size.width, height: size.height * 0.35)
            context.fill(
                Path(wash),
                with: .linearGradient(
                    Gradient(colors: [QuestTheme.gold.opacity(0.10 * pulse), .clear]),
                    startPoint: CGPoint(x: size.width / 2, y: 0),
                    endPoint: CGPoint(x: size.width / 2, y: wash.maxY)
                )
            )
            for i in 0..<14 {
                let local = (phase + Double(i) * 0.618).truncatingRemainder(dividingBy: 1)
                let alpha = sin(local * .pi) * 0.35
                guard alpha > 0 else { continue }
                let x = size.width * Double((i * 53) % 89 + 5) / 99
                let y = size.height * (1.05 - local * 1.1)
                let coin = CGRect(x: x - 3, y: y - 3, width: 6, height: 6)
                let tint = i % 3 == 0 ? QuestTheme.mint : PigUpPalette.goldBright
                context.fill(Path(ellipseIn: coin), with: .color(tint.opacity(alpha * 0.5)))
            }
        }
    }
}
