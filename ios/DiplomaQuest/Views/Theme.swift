import SwiftUI

enum QuestTheme {
    static let background = Color(red: QuestContrast.canvas.red, green: QuestContrast.canvas.green, blue: QuestContrast.canvas.blue)
    static let card = Color(red: 0.085, green: 0.105, blue: 0.185)
    static let violet = Color(red: QuestContrast.violet.red, green: QuestContrast.violet.green, blue: QuestContrast.violet.blue)
    static let ink = Color(red: QuestContrast.ink.red, green: QuestContrast.ink.green, blue: QuestContrast.ink.blue)
    static let mint = Color(red: 0.37, green: 0.91, blue: 0.76)
    static let gold = Color(red: 1, green: 0.76, blue: 0.35)
}

struct QuestPanel<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 14) { content }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(QuestTheme.card, in: RoundedRectangle(cornerRadius: 22))
            .overlay(RoundedRectangle(cornerRadius: 22).stroke(.white.opacity(0.09)))
    }
}

struct MetricView: View {
    let caption: String
    let number: String
    let icon: String
    var body: some View {
        QuestPanel {
            Image(systemName: icon).foregroundStyle(QuestTheme.gold)
            Text(number).font(.title2.bold()).monospacedDigit()
            Text(caption).font(.caption).foregroundStyle(.secondary)
        }
    }
}

struct ActionButton: View {
    let title: String
    let symbol: String
    var disabled = false
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Label(title, systemImage: symbol)
                .font(.subheadline.bold())
                .frame(maxWidth: .infinity, minHeight: QuestContrast.minimumTarget)
                .background(disabled ? Color.gray.opacity(0.3) : QuestTheme.violet, in: RoundedRectangle(cornerRadius: 13))
                .foregroundStyle(QuestTheme.ink)
        }.disabled(disabled)
    }
}

struct PageHeader: View {
    let eyebrow: String
    let title: String
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(eyebrow.uppercased()).font(.caption.bold()).tracking(2).foregroundStyle(QuestTheme.mint)
            Text(title).font(.largeTitle.bold())
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension View {
    func questCanvas() -> some View {
        self.background(QuestTheme.background.ignoresSafeArea()).preferredColorScheme(.dark)
    }
}
