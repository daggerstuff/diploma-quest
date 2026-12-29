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

struct RecentChip: Identifiable {
    let id = UUID()
    let text: String
    let won: Bool
}
