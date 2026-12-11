import Foundation

// Contrast and target sizing for the iOS client (DIP-201, DIP-248).
//
// White on the violet button measured about 2.96:1, below the 4.5:1 the pilot needs, and
// the fix is only provable if the colours are numbers. The theme builds these swatches
// from the values here, and the tests compute the WCAG ratio instead of trusting a
// screenshot. Foundation-only so the Linux gate type-checks them.

struct QuestRGB: Equatable, Sendable {
    let red: Double
    let green: Double
    let blue: Double
}

enum QuestContrast {
    static let canvas = QuestRGB(red: 0.035, green: 0.047, blue: 0.105)
    static let violet = QuestRGB(red: 0.67, green: 0.49, blue: 1)
    static let ink = QuestRGB(red: 0.06, green: 0.04, blue: 0.12)
    static let gold = QuestRGB(red: 1, green: 0.76, blue: 0.35)

    static let minimumTextRatio = 4.5
    static let minimumTarget: Double = 44

    static func ratio(
        _ foreground: QuestRGB,
        on background: QuestRGB
    ) -> Double {
        let first = luminance(foreground)
        let second = luminance(background)
        return (max(first, second) + 0.05) / (min(first, second) + 0.05)
    }

    static func luminance(_ color: QuestRGB) -> Double {
        func channel(_ value: Double) -> Double {
            value <= 0.03928 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(color.red) + 0.7152 * channel(color.green) + 0.0722 * channel(color.blue)
    }
}
