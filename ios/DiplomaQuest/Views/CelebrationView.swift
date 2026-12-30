import SwiftUI

struct CelebrationView: View {
    let beat: CelebrationBeat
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
                    .accessibilityLabel("Ellie celebrates your achievement")
                Text(beat.title.uppercased())
                    .font(QuestFont.pixel(9))
                    .tracking(1.2)
                    .foregroundStyle(QuestTheme.mint)
                    .accessibilityIdentifier("celebration-title")
                ForEach(beat.parts, id: \.self) { part in
                    Text(part)
                        .font(QuestFont.display(20, weight: .bold))
                        .foregroundStyle(QuestTheme.gold)
                }
                Button("Continue adventure") { onDismiss() }
                    .buttonStyle(.borderedProminent)
                    .tint(QuestTheme.violet)
                    .foregroundStyle(QuestTheme.ink)
                    .padding(.top, 6)
                    .accessibilityIdentifier("celebration-continue")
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
