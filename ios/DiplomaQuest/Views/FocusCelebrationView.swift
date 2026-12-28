import SwiftUI

struct FocusCelebrationView: View {
    let celebration: FocusCelebration
    let onDismiss: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var popped = false

    var body: some View {
        ZStack {
            QuestTheme.room.ignoresSafeArea()
            VStack(spacing: 12) {
                Image("EllieCelebrate")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 150, height: 175)
                    .scaleEffect(reduceMotion || popped ? 1 : 0.88)
                    .opacity(reduceMotion || popped ? 1 : 0.4)
                    .accessibilityLabel("Ellie celebrates your finished session")
                Text("TIMED SESSION COMPLETE!")
                    .font(QuestFont.pixel(9))
                    .tracking(1.2)
                    .foregroundStyle(QuestTheme.mint)
                ForEach(celebration.parts, id: \.self) { part in
                    Text(part)
                        .font(QuestFont.display(20, weight: .bold))
                        .foregroundStyle(QuestTheme.gold)
                }
                Button("Continue adventure") { onDismiss() }
                    .buttonStyle(.borderedProminent)
                    .tint(QuestTheme.violet)
                    .foregroundStyle(QuestTheme.ink)
                    .padding(.top, 6)
            }
            .padding(24)
        }
        .onAppear {
            guard !reduceMotion else {
                popped = true
                return
            }
            withAnimation(.spring(response: 0.5, dampingFraction: 0.6)) { popped = true }
        }
    }
}
