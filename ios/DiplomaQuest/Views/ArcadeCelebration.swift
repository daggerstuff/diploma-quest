import SwiftUI

// Celebration layer (docs/CELEBRATION.md): one shot per settled spin — a tier-tinted
// glow swells behind the cabinet while coins arc up toward the wallet metrics. T1/T2/T3
// scale the coin count; the caller never shows it under Reduce Motion.
struct CelebrationArc: View {
    let tier: ArcadeWinTier
    let amount: Int
    let start: Date
    let coinCount: Int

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
            let t = min(max(timeline.date.timeIntervalSince(start) / 1.4, 0), 1)
            Canvas { context, size in
                let boardCenter = CGPoint(x: size.width / 2, y: size.height * 0.45)
                let glow = (1 - t) * (tier == .t3 ? 0.5 : 0.35)
                if glow > 0 {
                    let radius = size.width * 0.85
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
                guard amount > 0 else { return }
                // Coins leave the board center and arc up toward the wallet metrics.
                let target = CGPoint(x: size.width / 2, y: -size.height * 0.35)
                let control = CGPoint(x: (boardCenter.x + target.x) / 2, y: min(boardCenter.y, target.y) - size.height * 0.3)
                for i in 0..<coinCount {
                    let delay = Double(i) * 0.04
                    let local = min(max((t - delay) / (1 - delay), 0), 1)
                    guard local > 0 else { continue }
                    let u = 1 - local
                    let jitter = CGFloat((i * 37) % 11 - 5) * 1.5
                    let x = u * u * boardCenter.x + 2 * u * local * control.x + local * local * target.x + jitter
                    let y = u * u * boardCenter.y + 2 * u * local * control.y + local * local * target.y + CGFloat((i * 53) % 11 - 5) * 1.5
                    let alpha = local > 0.82 ? max((1 - local) / 0.18, 0) : 1.0
                    let coin = CGRect(x: x - size.width * 0.02, y: y - size.width * 0.02, width: size.width * 0.04, height: size.width * 0.04)
                    context.fill(Path(ellipseIn: coin), with: .color(glowColor.opacity(alpha)))
                }
            }
        }
    }
}
